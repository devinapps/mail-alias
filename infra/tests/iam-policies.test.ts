import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Mẫu chính sách IAM (SPEC-4/R-16, DSN-1/RZ-92, RZ-81, RZ-83, DM-42). Test phân tích JSON:
// điền chỗ trống cho từng môi trường rồi hỏi "hành động này trên tài nguyên này có được phép
// không" theo luật IAM (Deny thắng Allow, mặc định từ chối).

// Phạm vi: file này chỉ chứng minh các chính sách quyền (permission policy). Chính sách tin cậy OIDC
// (trust policy: ai được nhận role, điều kiện sub/aud) và việc giới hạn role pipeline theo từng môi
// trường KHÔNG được chứng minh ở đây, thuộc TK-47. Tên test chỉ nói điều đã chứng minh: không Allow
// nào cấp iam:* hay sts:*.
//
// DSN-1 0.1.1 (SRC-23, owner duyệt 2026-10-28) chốt ba điểm từng mở:
//   - Role EC2 có quyền đọc ECR để `docker pull` trên instance (RZ-92): ecr:GetAuthorizationToken
//     trên "*", ecr:BatchGetImage và ecr:GetDownloadUrlForLayer chỉ trên kho ảnh của dự án. Kho ảnh
//     là MỘT kho chung cho cả hai môi trường (DSN-1/DM-36, SPEC-4/R-02: build một lần, staging và
//     production dùng cùng digest; PLAN-1/TK-47: một repo ECR), nên hai môi trường dùng cùng
//     `<ecr-repository>` và test này KHÔNG chứng minh "không kéo được ảnh của môi trường kia".
//   - Role pipeline có ssm:GetCommandInvocation để đọc kết quả SendCommand (RZ-92).
//   - Role EC2 KHÔNG có rds-db:connect (DEC-23): mật khẩu role DB lấy từ SSM prefix `/<env>/`.

const dir = resolve(__dirname, '../aws/iam');

interface Statement {
  Sid?: string;
  Effect: 'Allow' | 'Deny';
  Action: string | string[];
  Resource: string | string[];
  Condition?: unknown;
}
interface Policy {
  Version: string;
  Statement: Statement[];
}

const list = (v: string | string[]): string[] => (Array.isArray(v) ? v : [v]);

const ec2Template = readFileSync(resolve(dir, 'ec2-role-policy.json'), 'utf8');
const oidcTemplate = readFileSync(resolve(dir, 'github-oidc-role-policy.json'), 'utf8');
const ec2Raw: Policy = JSON.parse(ec2Template);
const oidcRaw: Policy = JSON.parse(oidcTemplate);

// Giá trị giả của test, không phải id thật.
const values = (env: string): Record<string, string> => ({
  '<env>': env,
  '<aws-account-id>': 'ACCOUNT',
  '<aws-region>': 'REGION',
  '<ec2-instance-id>': `i-${env}`,
  '<ses-identity>': 'ses-identity',
  '<ecr-repository>': 'ecr-repo',
});

function fill(template: string, env: string): Policy {
  let text = template;
  for (const [key, value] of Object.entries(values(env))) text = text.split(key).join(value);
  return JSON.parse(text);
}

// Hành động IAM không phân biệt hoa thường; ARN tài nguyên thì phân biệt. `*` là chuỗi bất kỳ, `?` đúng một ký tự.
const wildcard = (pattern: string, text: string, ignoreCase: boolean): boolean =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
    ignoreCase ? 'i' : '',
  ).test(text);

const unsupported = ['Condition', 'NotAction', 'NotResource', 'Principal', 'NotPrincipal'] as const;

function allowed(policy: Policy, action: string, resource: string): boolean {
  // Bộ đánh giá này chỉ hiểu Effect/Action/Resource; phần tử khác không được lặng lẽ bỏ qua.
  for (const s of policy.Statement) {
    for (const key of unsupported) {
      if (key in s) throw new Error(`Bộ đánh giá IAM không hỗ trợ ${key} (statement ${s.Sid ?? '?'})`);
    }
  }
  const matches = (s: Statement) =>
    list(s.Action).some((a) => wildcard(a, action, true)) && list(s.Resource).some((r) => wildcard(r, resource, false));
  const hit = policy.Statement.filter(matches);
  if (hit.some((s) => s.Effect === 'Deny')) return false;
  return hit.some((s) => s.Effect === 'Allow');
}

const arn = (env: string) => ({
  parameter: `arn:aws:ssm:REGION:ACCOUNT:parameter/${env}/secrets/google-key`,
  logGroup: `arn:aws:logs:REGION:ACCOUNT:log-group:/${env}/mail-alias:log-stream:api`,
  ecrRepo: 'arn:aws:ecr:REGION:ACCOUNT:repository/ecr-repo',
  instance: `arn:aws:ec2:REGION:ACCOUNT:instance/i-${env}`,
});

const dbUserArn = (env: string) => `arn:aws:rds-db:REGION:ACCOUNT:dbuser:db-${env}/app`;
const rdsInstance = (env: string) => `arn:aws:rds:REGION:ACCOUNT:db:${env}-mail-alias`;
const rdsSnapshot = (env: string) => `arn:aws:rds:REGION:ACCOUNT:snapshot:${env}-mail-alias-snapshot`;
const rdsAutoBackup = (env: string) => `arn:aws:rds:REGION:ACCOUNT:auto-backup:ab-${env}`;

const pairs = [
  ['production', 'staging'],
  ['staging', 'production'],
] as const;

describe('mẫu chính sách IAM', () => {
  it('SPEC-4/AC-22 role EC2 thử xóa một bản sao lưu thì bị từ chối, bản sao lưu còn nguyên', () => {
    for (const env of ['staging', 'production']) {
      const policy = fill(ec2Template, env);
      // DSN-1/DM-42: không có DeleteDBSnapshot, ModifyDBInstance, DeleteDBInstance.
      for (const action of ['rds:DeleteDBSnapshot', 'rds:ModifyDBInstance', 'rds:DeleteDBInstance']) {
        expect(allowed(policy, action, '*')).toBe(false);
        expect(allowed(policy, action, rdsInstance(env))).toBe(false);
        expect(allowed(policy, action, rdsSnapshot(env))).toBe(false);
      }
      expect(allowed(policy, 'rds:DeleteDBInstanceAutomatedBackup', rdsAutoBackup(env))).toBe(false);
    }

    // Từ chối tường minh (không chỉ nhờ mặc định), để một chính sách khác gắn thêm cũng không mở lại được.
    const denied = ec2Raw.Statement.filter((s) => s.Effect === 'Deny')
      .flatMap((s) => list(s.Action))
      .map((a) => a.toLowerCase());
    for (const action of [
      'rds:deletedbsnapshot',
      'rds:modifydbinstance',
      'rds:deletedbinstance',
      'rds:deletedbinstanceautomatedbackup',
    ]) {
      expect(denied).toContain(action);
    }

    // DSN-1/RZ-92: role EC2 không có hành động ECR nào ngoài ba hành động owner đã duyệt ở SRC-23
    // (GetAuthorizationToken, BatchGetImage, GetDownloadUrlForLayer): không push, không xóa, không
    // quản trị kho. Danh sách dưới đây gồm cả hành động push/xóa/quản trị lẫn BatchCheckLayerAvailability
    // (không phải push hay xóa, nhưng nằm ngoài ba hành động đã duyệt).
    for (const env of ['staging', 'production']) {
      const policy = fill(ec2Template, env);
      for (const action of [
        'ecr:PutImage',
        'ecr:InitiateLayerUpload',
        'ecr:UploadLayerPart',
        'ecr:CompleteLayerUpload',
        'ecr:BatchCheckLayerAvailability',
        'ecr:BatchDeleteImage',
        'ecr:DeleteRepository',
        'ecr:PutLifecyclePolicy',
        'ecr:SetRepositoryPolicy',
      ]) {
        expect(allowed(policy, action, arn(env).ecrRepo), action).toBe(false);
        expect(allowed(policy, action, '*'), action).toBe(false);
      }
      // DSN-1/DEC-23: không còn rds-db:connect, không dòng Allow nào đụng RDS.
      expect(allowed(policy, 'rds-db:connect', dbUserArn(env))).toBe(false);
    }
    expect(ec2Template).not.toMatch(/rds-db:connect/i);
    expect(ec2Raw.Statement.some((s) => s.Effect === 'Allow' && list(s.Action).some((a) => /^rds/i.test(a)))).toBe(false);

    // RZ-92, RZ-83: role pipeline không có quyền RDS nào.
    for (const env of ['staging', 'production']) {
      const oidc = fill(oidcTemplate, env);
      expect(allowed(oidc, 'rds:DeleteDBSnapshot', rdsSnapshot(env))).toBe(false);
      expect(allowed(oidc, 'rds:DescribeDBInstances', rdsInstance(env))).toBe(false);
    }
    expect(oidcRaw.Statement.some((s) => s.Effect === 'Allow' && list(s.Action).some((a) => /^rds/i.test(a)))).toBe(
      false,
    );
  });

  it('SPEC-4/AC-45 backend production thử đọc kho dữ liệu của staging thì bị từ chối', () => {
    const production = fill(ec2Template, 'production');
    const staging = fill(ec2Template, 'staging');

    // DSN-1/DEC-23: đăng nhập DB bằng mật khẩu role DB lấy từ SSM prefix của môi trường mình, nên
    // quyền tới kho dữ liệu là quyền đọc tham số `/<env>/*`: đọc của mình được, của môi trường kia không.
    expect(allowed(production, 'ssm:GetParameter', arn('production').parameter)).toBe(true);
    expect(allowed(staging, 'ssm:GetParameter', arn('staging').parameter)).toBe(true);
    expect(allowed(production, 'ssm:GetParameter', arn('staging').parameter)).toBe(false);
    expect(allowed(staging, 'ssm:GetParameter', arn('production').parameter)).toBe(false);

    // Không kết nối bằng IAM (rds-db:connect) vào bất kỳ kho nào, không đọc mô tả, không đọc bản sao lưu.
    for (const [self, other] of pairs) {
      const policy = fill(ec2Template, self);
      expect(allowed(policy, 'rds-db:connect', dbUserArn(self))).toBe(false);
      expect(allowed(policy, 'rds-db:connect', dbUserArn(other))).toBe(false);
      expect(allowed(policy, 'rds:DescribeDBInstances', rdsInstance(other))).toBe(false);
      expect(allowed(policy, 'rds:DescribeDBSnapshots', rdsSnapshot(other))).toBe(false);
    }

    // Không dòng Allow nào đụng tới RDS (rds:* hay rds-db:*).
    for (const s of ec2Raw.Statement.filter((x) => x.Effect === 'Allow')) {
      expect(list(s.Action).filter((a) => /^rds/i.test(a))).toEqual([]);
    }
  });

  it('SPEC-4/AC-81 backend production thử đọc kho tạm, bí mật và log của staging thì mỗi lần đều bị từ chối', () => {
    for (const [self, other] of pairs) {
      const policy = fill(ec2Template, self);

      // Bí mật: chỉ GetParameter trên prefix `/<env>/` của mình (RZ-81).
      expect(allowed(policy, 'ssm:GetParameter', arn(self).parameter)).toBe(true);
      expect(allowed(policy, 'ssm:GetParameter', arn(other).parameter)).toBe(false);
      expect(allowed(policy, 'ssm:GetParameter', `arn:aws:ssm:REGION:ACCOUNT:parameter/${other}`)).toBe(false);
      expect(allowed(policy, 'ssm:GetParameters', arn(other).parameter)).toBe(false);
      expect(allowed(policy, 'ssm:GetParametersByPath', arn(other).parameter)).toBe(false);
      expect(allowed(policy, 'ssm:GetParameterHistory', arn(other).parameter)).toBe(false);

      // Log: ghi được log group của mình, không đọc, không ghi log của môi trường kia.
      expect(allowed(policy, 'logs:PutLogEvents', arn(self).logGroup)).toBe(true);
      expect(allowed(policy, 'logs:PutLogEvents', arn(other).logGroup)).toBe(false);
      expect(allowed(policy, 'logs:GetLogEvents', arn(other).logGroup)).toBe(false);
      expect(allowed(policy, 'logs:FilterLogEvents', arn(other).logGroup)).toBe(false);

      // Kho tạm là đĩa của chính EC2 (DSN-1/DEC-07): không S3, không EBS, không EC2 nào để chạm
      // kho tạm của môi trường kia.
      for (const action of ['s3:GetObject', 's3:ListBucket', 'ec2:CreateSnapshot', 'ec2:AttachVolume']) {
        expect(allowed(policy, action, '*')).toBe(false);
        expect(allowed(policy, action, arn(other).instance)).toBe(false);
      }
    }
  });

  it('SPEC-4/AC-81 role EC2 chỉ có đọc ECR, SSM, SES, log, không ký tự đại diện ở hành động, không Allow nào cấp iam:* hay sts:*', () => {
    const allows = ec2Raw.Statement.filter((s) => s.Effect === 'Allow');
    const actions = allows.flatMap((s) => list(s.Action));

    expect(ec2Raw.Version).toBe('2012-10-17');
    expect(actions.length).toBeGreaterThan(0);
    for (const a of actions) {
      expect(a).not.toContain('*');
      expect(a.split(':')[0]).toMatch(/^(ecr|ssm|ses|logs)$/);
    }
    // Không Allow nào cấp hành động iam:* hay sts:* (không tạo khóa truy cập, không nhận role khác).
    expect(actions.filter((a) => /^(iam|sts):/i.test(a))).toEqual([]);
    // DSN-1/RZ-92: ECR đúng ba hành động đã duyệt ở SRC-23 để `docker pull`; không hành động nào khác.
    expect(actions.filter((a) => a.startsWith('ecr:')).sort()).toEqual([
      'ecr:BatchGetImage',
      'ecr:GetAuthorizationToken',
      'ecr:GetDownloadUrlForLayer',
    ]);
    for (const env of ['staging', 'production']) {
      const p = fill(ec2Template, env);
      expect(allowed(p, 'ecr:GetAuthorizationToken', '*')).toBe(true);
      expect(allowed(p, 'ecr:BatchGetImage', arn(env).ecrRepo)).toBe(true);
      expect(allowed(p, 'ecr:GetDownloadUrlForLayer', arn(env).ecrRepo)).toBe(true);
      // Kéo ảnh chỉ trên kho ảnh của dự án (kho chung của hai môi trường), không trên kho khác hay mọi kho.
      const other = 'arn:aws:ecr:REGION:ACCOUNT:repository/other';
      expect(allowed(p, 'ecr:BatchGetImage', other)).toBe(false);
      expect(allowed(p, 'ecr:GetDownloadUrlForLayer', other)).toBe(false);
      expect(allowed(p, 'ecr:BatchGetImage', '*')).toBe(false);
      expect(allowed(p, 'ecr:GetDownloadUrlForLayer', '*')).toBe(false);
    }
    // RZ-81: SSM chỉ đọc tham số; RZ-99: không PutParameter.
    expect(actions.filter((a) => a.startsWith('ssm:')).sort()).toEqual(['ssm:GetParameter', 'ssm:GetParameterHistory']);
    const production = fill(ec2Template, 'production');
    expect(allowed(production, 'ssm:PutParameter', arn('production').parameter)).toBe(false);
    // Không có chỗ nào cho IAM, STS hay KMS: không tạo khóa truy cập, không nhận role khác.
    for (const a of ['iam:CreateAccessKey', 'iam:CreateUser', 'sts:AssumeRole', 'kms:Decrypt']) {
      expect(allowed(production, a, '*')).toBe(false);
    }
    // Tài nguyên: không "*" trần, mọi dòng Allow gắn với môi trường, kho dữ liệu hoặc danh tính SES.
    // Ngoại lệ duy nhất: ecr:GetAuthorizationToken dùng "*" (đăng nhập ECR không có tài nguyên con).
    for (const s of allows) {
      for (const r of list(s.Resource)) {
        if (r === '*') {
          expect(list(s.Action)).toEqual(['ecr:GetAuthorizationToken']);
          continue;
        }
        expect(r).toMatch(/<env>|<ecr-repository>|<ses-identity>/);
      }
    }
    // Không id tài khoản hay vùng thật: chỉ chỗ trống.
    expect(ec2Template).not.toMatch(/\b\d{12}\b/);
    expect(ec2Template).not.toMatch(/\b(us|eu|ap|sa|ca|me|af)-[a-z]+-\d\b/);
  });

  it('SPEC-4/AC-45 role OIDC của GitHub chỉ ECR push, ssm:SendCommand tới EC2 của môi trường và ssm:GetCommandInvocation, không Allow nào cấp iam:* hay sts:*', () => {
    const allows = oidcRaw.Statement.filter((s) => s.Effect === 'Allow');
    const actions = allows.flatMap((s) => list(s.Action));

    expect(oidcRaw.Version).toBe('2012-10-17');
    for (const a of actions) expect(a).not.toContain('*');
    // Không Allow nào cấp hành động iam:* hay sts:*.
    expect(actions.filter((a) => /^(iam|sts):/i.test(a))).toEqual([]);
    // ECR chỉ đẩy: không kéo về, không xóa ảnh.
    expect([...actions].sort()).toEqual(
      [
        'ecr:BatchCheckLayerAvailability',
        'ecr:CompleteLayerUpload',
        'ecr:GetAuthorizationToken',
        'ecr:InitiateLayerUpload',
        'ecr:PutImage',
        'ecr:UploadLayerPart',
        'ssm:GetCommandInvocation',
        'ssm:SendCommand',
      ].sort(),
    );
    // Chỉ hai hành động được dùng Resource "*", mỗi hành động một dòng riêng:
    //  - ecr:GetAuthorizationToken: đăng nhập ECR không có tài nguyên con.
    //  - ssm:GetCommandInvocation (DSN-1/RZ-92): CHƯA xác nhận được IAM có hỗ trợ giới hạn theo
    //    tài nguyên cho hành động này (chưa kiểm được bảng Service Authorization Reference của
    //    Systems Manager; chưa thấy condition key riêng). Các chính sách do AWS quản lý (ví dụ
    //    AmazonSSMServiceRolePolicy) cấp hành động này trên "*", nên mẫu cũng để "*" trong một
    //    statement riêng, chỉ một hành động đọc. Rủi ro còn lại: role OIDC của một môi trường đọc được
    //    kết quả lệnh SSM của môi trường kia nếu hai role chung tài khoản; giảm bằng tách role theo
    //    môi trường ở TK-47 và tách tài khoản nếu có. Test này không chứng minh phạm vi theo môi trường
    //    cho hành động này.
    for (const s of allows) {
      if (list(s.Resource).includes('*')) {
        expect(['ecr:GetAuthorizationToken', 'ssm:GetCommandInvocation']).toContain(list(s.Action)[0]);
        expect(list(s.Action)).toHaveLength(1);
      }
    }

    for (const [self, other] of pairs) {
      const p = fill(oidcTemplate, self);
      expect(allowed(p, 'ssm:SendCommand', arn(self).instance)).toBe(true);
      expect(allowed(p, 'ssm:SendCommand', 'arn:aws:ssm:REGION::document/AWS-RunShellScript')).toBe(true);
      // Đọc kết quả lệnh để dừng chuỗi khi một bước lỗi; chỉ đọc, không hủy lệnh, không liệt kê lệnh.
      expect(allowed(p, 'ssm:GetCommandInvocation', '*')).toBe(true);
      for (const a of ['ssm:CancelCommand', 'ssm:ListCommands', 'ssm:ListCommandInvocations', 'ssm:SendAutomationSignal']) {
        expect(allowed(p, a, '*'), a).toBe(false);
      }
      // Không gửi lệnh tới EC2 của môi trường kia, không gửi tới mọi EC2.
      expect(allowed(p, 'ssm:SendCommand', arn(other).instance)).toBe(false);
      expect(allowed(p, 'ssm:SendCommand', 'arn:aws:ec2:REGION:ACCOUNT:instance/*')).toBe(false);
      // Không phiên Operator, không tạo khóa dài hạn, không đọc bí mật.
      for (const a of ['iam:CreateAccessKey', 'sts:AssumeRole', 'ssm:GetParameter', 'ssm:StartSession']) {
        expect(allowed(p, a, arn(self).parameter)).toBe(false);
      }
    }
    expect(oidcTemplate).not.toMatch(/\b\d{12}\b/);
    expect(oidcTemplate).not.toMatch(/\b(us|eu|ap|sa|ca|me|af)-[a-z]+-\d\b/);
  });
});

describe('bộ đánh giá IAM của test', () => {
  const policy = (...statement: object[]): Policy => ({ Version: '2012-10-17', Statement: statement as Statement[] });
  const allow = { Effect: 'Allow', Action: 'ssm:GetParameter', Resource: 'arn:aws:ssm:REGION:ACCOUNT:parameter/a' };

  it('statement có Condition thì ném lỗi, không lặng lẽ bỏ qua', () => {
    const p = policy({ ...allow, Condition: { StringEquals: { 'aws:RequestedRegion': 'x' } } });
    expect(() => allowed(p, 'ssm:GetParameter', allow.Resource)).toThrow(/Condition/);
  });

  it('statement có NotAction, NotResource, Principal hay NotPrincipal thì ném lỗi nêu đúng phần tử', () => {
    for (const key of ['NotAction', 'NotResource', 'Principal', 'NotPrincipal']) {
      const p = policy({ ...allow, [key]: '*' });
      expect(() => allowed(p, 'ssm:GetParameter', allow.Resource)).toThrow(new RegExp(`không hỗ trợ ${key}`));
    }
  });

  it('phần tử không hỗ trợ ở bất kỳ statement nào cũng ném lỗi, kể cả khi statement đó không khớp', () => {
    const p = policy(allow, { Effect: 'Deny', NotAction: 'ssm:*', Resource: '*' });
    expect(() => allowed(p, 'ssm:GetParameter', allow.Resource)).toThrow(/NotAction/);
  });

  it('ARN tài nguyên phân biệt hoa thường, còn hành động thì không', () => {
    const p = policy(allow);
    expect(allowed(p, 'ssm:GetParameter', allow.Resource)).toBe(true);
    expect(allowed(p, 'SSM:getparameter', allow.Resource)).toBe(true);
    expect(allowed(p, 'ssm:GetParameter', allow.Resource.toUpperCase())).toBe(false);
    expect(allowed(p, 'ssm:GetParameter', 'arn:aws:ssm:REGION:ACCOUNT:Parameter/a')).toBe(false);
  });

  it('`?` khớp đúng một ký tự', () => {
    const p = policy({ Effect: 'Allow', Action: 'ssm:Get?arameter', Resource: 'arn:x:parameter/?' });
    expect(allowed(p, 'ssm:GetParameter', 'arn:x:parameter/a')).toBe(true);
    expect(allowed(p, 'ssm:GetParameter', 'arn:x:parameter/')).toBe(false);
    expect(allowed(p, 'ssm:GetParameter', 'arn:x:parameter/ab')).toBe(false);
    expect(allowed(p, 'ssm:GetXParameter', 'arn:x:parameter/a')).toBe(false);
    expect(allowed(p, 'ssm:Get?arameter', 'arn:x:parameter/?')).toBe(true);
  });
});

describe('mỗi dòng Allow cho đúng hành động trên đúng tài nguyên', () => {
  const account = 'ACCOUNT';
  const region = 'REGION';
  const ec2Expected = (env: string): Record<string, string> => ({
    EcrLogin: '*',
    ReadOwnEnvironmentEcrImage: `arn:aws:ecr:${region}:${account}:repository/ecr-repo`,
    ReadOwnEnvironmentSecrets: `arn:aws:ssm:${region}:${account}:parameter/${env}/secrets/google-key`,
    ReadInviteProofSwitchHistory: `arn:aws:ssm:${region}:${account}:parameter/${env}/settings/invite_proof_enabled`,
    SendAlertMailFromOwnIdentity: `arn:aws:ses:${region}:${account}:identity/ses-identity`,
    WriteOwnEnvironmentLogs: `arn:aws:logs:${region}:${account}:log-group:/${env}/mail-alias`,
  });
  const oidcExpected = (env: string): Record<string, string> => ({
    EcrLogin: '*',
    EcrPushOnly: `arn:aws:ecr:${region}:${account}:repository/ecr-repo`,
    DeployToOwnEnvironmentInstanceOnly: `arn:aws:ec2:${region}:${account}:instance/i-${env}`,
    ReadCommandResult: '*',
  });

  const check = (template: string, raw: Policy, expected: (env: string) => Record<string, string>) => {
    const sids = raw.Statement.filter((s) => s.Effect === 'Allow').map((s) => s.Sid);
    expect([...sids].sort()).toEqual(Object.keys(expected('staging')).sort());
    for (const env of ['staging', 'production']) {
      const filled = fill(template, env);
      // Chỗ trống đã điền hết: không còn <tên-chỗ-trống> nào.
      expect(JSON.stringify(filled)).not.toMatch(/<[a-z-]+>/);
      for (const s of filled.Statement.filter((x) => x.Effect === 'Allow')) {
        const resource = expected(env)[s.Sid as string];
        for (const action of list(s.Action)) expect(allowed(filled, action, resource), `${s.Sid} ${action}`).toBe(true);
      }
    }
  };

  it('role EC2: ECR kéo ảnh, SES gửi thư, log ghi, ssm đọc đúng tài nguyên của môi trường, không có rds-db', () => {
    check(ec2Template, ec2Raw, ec2Expected);
    const p = fill(ec2Template, 'staging');
    expect(allowed(p, 'ses:SendEmail', `arn:aws:ses:${region}:${account}:identity/other`)).toBe(false);
    expect(allowed(p, 'logs:CreateLogStream', 'arn:aws:logs:REGION:ACCOUNT:log-group:/production/mail-alias')).toBe(false);
    expect(allowed(p, 'ssm:GetParameterHistory', ec2Expected('staging').ReadOwnEnvironmentSecrets)).toBe(false);
  });

  it('role OIDC: ECR đăng nhập và đẩy ảnh, SendCommand tới đúng EC2 của môi trường, đọc kết quả lệnh', () => {
    check(oidcTemplate, oidcRaw, oidcExpected);
    const p = fill(oidcTemplate, 'staging');
    expect(allowed(p, 'ecr:PutImage', `arn:aws:ecr:${region}:${account}:repository/other`)).toBe(false);
    expect(allowed(p, 'ecr:PutImage', '*')).toBe(false);
  });
});
