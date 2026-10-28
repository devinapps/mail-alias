import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Mẫu chính sách IAM (SPEC-4/R-16, DSN-1/RZ-92, RZ-81, RZ-83, DM-42). Test phân tích JSON:
// điền chỗ trống cho từng môi trường rồi hỏi "hành động này trên tài nguyên này có được phép
// không" theo luật IAM (Deny thắng Allow, mặc định từ chối).

// Phạm vi: file này chỉ chứng minh các chính sách quyền (permission policy). Chính sách tin cậy OIDC
// (trust policy: ai được nhận role, điều kiện sub/aud) và việc giới hạn role pipeline theo từng môi
// trường KHÔNG được chứng minh ở đây, thuộc TK-47. Tên test chỉ nói điều đã chứng minh: không Allow
// nào cấp iam:* hay sts:*.
//
// Ba điểm còn MỞ, chờ chủ dự án quyết bản sửa DSN-1; chúng KHÔNG phải test đã qua:
//   1. Role EC2 chưa có quyền kéo ảnh ECR (ecr:GetAuthorizationToken, ecr:BatchGetImage,
//      ecr:GetDownloadUrlForLayer).
//   2. Role pipeline chưa có ssm:GetCommandInvocation (đọc kết quả SendCommand).
//   3. rds-db:connect trong role EC2 chưa được xác nhận có đúng thiết kế hay không.
// Không thêm hay đổi gì về ba điểm này trước khi DSN-1 được sửa.

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../aws/iam');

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
  '<db-resource-id>': `db-${env}`,
  '<db-user>': 'app',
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
  dbUser: `arn:aws:rds-db:REGION:ACCOUNT:dbuser:db-${env}/app`,
  instance: `arn:aws:ec2:REGION:ACCOUNT:instance/i-${env}`,
});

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

    // Chính môi trường mình thì được.
    expect(allowed(production, 'rds-db:connect', arn('production').dbUser)).toBe(true);
    expect(allowed(staging, 'rds-db:connect', arn('staging').dbUser)).toBe(true);

    // Môi trường kia thì không: không kết nối, không đọc mô tả, không đọc bản sao lưu.
    expect(allowed(production, 'rds-db:connect', arn('staging').dbUser)).toBe(false);
    expect(allowed(production, 'rds:DescribeDBInstances', rdsInstance('staging'))).toBe(false);
    expect(allowed(production, 'rds:DescribeDBSnapshots', rdsSnapshot('staging'))).toBe(false);
    expect(allowed(staging, 'rds-db:connect', arn('production').dbUser)).toBe(false);

    // Mọi dòng Allow đụng tới RDS đều gắn vào danh tính kho dữ liệu của môi trường, không có "*" trần.
    for (const s of ec2Raw.Statement.filter((x) => x.Effect === 'Allow')) {
      if (!list(s.Action).some((a) => /^rds/i.test(a))) continue;
      for (const r of list(s.Resource)) expect(r).toContain('<db-resource-id>');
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

  it('SPEC-4/AC-81 role EC2 chỉ có RDS, SSM, SES, log, không ký tự đại diện ở hành động, không Allow nào cấp iam:* hay sts:*', () => {
    const allows = ec2Raw.Statement.filter((s) => s.Effect === 'Allow');
    const actions = allows.flatMap((s) => list(s.Action));

    expect(ec2Raw.Version).toBe('2012-10-17');
    expect(actions.length).toBeGreaterThan(0);
    for (const a of actions) {
      expect(a).not.toContain('*');
      expect(a.split(':')[0]).toMatch(/^(rds-db|ssm|ses|logs)$/);
    }
    // Không Allow nào cấp hành động iam:* hay sts:* (không tạo khóa truy cập, không nhận role khác).
    expect(actions.filter((a) => /^(iam|sts):/i.test(a))).toEqual([]);
    // RZ-81: SSM chỉ đọc tham số; RZ-99: không PutParameter.
    expect(actions.filter((a) => a.startsWith('ssm:')).sort()).toEqual(['ssm:GetParameter', 'ssm:GetParameterHistory']);
    const production = fill(ec2Template, 'production');
    expect(allowed(production, 'ssm:PutParameter', arn('production').parameter)).toBe(false);
    // Không có chỗ nào cho IAM, STS hay KMS: không tạo khóa truy cập, không nhận role khác.
    for (const a of ['iam:CreateAccessKey', 'iam:CreateUser', 'sts:AssumeRole', 'kms:Decrypt']) {
      expect(allowed(production, a, '*')).toBe(false);
    }
    // Tài nguyên: không "*" trần, mọi dòng Allow gắn với môi trường, kho dữ liệu hoặc danh tính SES.
    for (const s of allows) {
      for (const r of list(s.Resource)) {
        expect(r).not.toBe('*');
        expect(r).toMatch(/<env>|<db-resource-id>|<ses-identity>/);
      }
    }
    // Không id tài khoản hay vùng thật: chỉ chỗ trống.
    expect(ec2Template).not.toMatch(/\b\d{12}\b/);
    expect(ec2Template).not.toMatch(/\b(us|eu|ap|sa|ca|me|af)-[a-z]+-\d\b/);
  });

  it('SPEC-4/AC-45 role OIDC của GitHub chỉ ECR push và ssm:SendCommand tới EC2 của môi trường, không Allow nào cấp iam:* hay sts:*', () => {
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
        'ssm:SendCommand',
      ].sort(),
    );
    // Chỉ ecr:GetAuthorizationToken được dùng Resource "*" (đăng nhập ECR không có tài nguyên con).
    for (const s of allows) {
      if (list(s.Resource).includes('*')) expect(list(s.Action)).toEqual(['ecr:GetAuthorizationToken']);
    }

    for (const [self, other] of pairs) {
      const p = fill(oidcTemplate, self);
      expect(allowed(p, 'ssm:SendCommand', arn(self).instance)).toBe(true);
      expect(allowed(p, 'ssm:SendCommand', 'arn:aws:ssm:REGION::document/AWS-RunShellScript')).toBe(true);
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
    ConnectToOwnDatabaseOnly: `arn:aws:rds-db:${region}:${account}:dbuser:db-${env}/app`,
    ReadOwnEnvironmentSecrets: `arn:aws:ssm:${region}:${account}:parameter/${env}/secrets/google-key`,
    ReadInviteProofSwitchHistory: `arn:aws:ssm:${region}:${account}:parameter/${env}/settings/invite_proof_enabled`,
    SendAlertMailFromOwnIdentity: `arn:aws:ses:${region}:${account}:identity/ses-identity`,
    WriteOwnEnvironmentLogs: `arn:aws:logs:${region}:${account}:log-group:/${env}/mail-alias`,
  });
  const oidcExpected = (env: string): Record<string, string> => ({
    EcrLogin: '*',
    EcrPushOnly: `arn:aws:ecr:${region}:${account}:repository/ecr-repo`,
    DeployToOwnEnvironmentInstanceOnly: `arn:aws:ec2:${region}:${account}:instance/i-${env}`,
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

  it('role EC2: SES gửi thư, log ghi, ssm đọc, rds-db kết nối đúng tài nguyên của môi trường', () => {
    check(ec2Template, ec2Raw, ec2Expected);
    const p = fill(ec2Template, 'staging');
    expect(allowed(p, 'ses:SendEmail', `arn:aws:ses:${region}:${account}:identity/other`)).toBe(false);
    expect(allowed(p, 'logs:CreateLogStream', 'arn:aws:logs:REGION:ACCOUNT:log-group:/production/mail-alias')).toBe(false);
    expect(allowed(p, 'ssm:GetParameterHistory', ec2Expected('staging').ReadOwnEnvironmentSecrets)).toBe(false);
  });

  it('role OIDC: ECR đăng nhập và đẩy ảnh, SendCommand tới đúng EC2 của môi trường', () => {
    check(oidcTemplate, oidcRaw, oidcExpected);
    const p = fill(oidcTemplate, 'staging');
    expect(allowed(p, 'ecr:PutImage', `arn:aws:ecr:${region}:${account}:repository/other`)).toBe(false);
    expect(allowed(p, 'ecr:PutImage', '*')).toBe(false);
  });
});
