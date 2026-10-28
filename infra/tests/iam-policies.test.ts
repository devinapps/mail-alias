import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Mẫu chính sách IAM (SPEC-4/R-16, DSN-1/RZ-92, RZ-81, RZ-83, DM-42). Test phân tích JSON:
// điền chỗ trống cho từng môi trường rồi hỏi "hành động này trên tài nguyên này có được phép
// không" theo luật IAM (Deny thắng Allow, mặc định từ chối).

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

const wildcard = (pattern: string, text: string): boolean =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i').test(text);

function allowed(policy: Policy, action: string, resource: string): boolean {
  const matches = (s: Statement) =>
    list(s.Action).some((a) => wildcard(a, action)) && list(s.Resource).some((r) => wildcard(r, resource));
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

  it('SPEC-4/AC-81 role EC2 chỉ có RDS, SSM, SES, log, không ký tự đại diện ở hành động, không khóa dài hạn', () => {
    const allows = ec2Raw.Statement.filter((s) => s.Effect === 'Allow');
    const actions = allows.flatMap((s) => list(s.Action));

    expect(ec2Raw.Version).toBe('2012-10-17');
    expect(actions.length).toBeGreaterThan(0);
    for (const a of actions) {
      expect(a).not.toContain('*');
      expect(a.split(':')[0]).toMatch(/^(rds-db|ssm|ses|logs)$/);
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

  it('SPEC-4/AC-45 role OIDC của GitHub chỉ ECR push và ssm:SendCommand tới EC2 của môi trường, không khóa dài hạn', () => {
    const allows = oidcRaw.Statement.filter((s) => s.Effect === 'Allow');
    const actions = allows.flatMap((s) => list(s.Action));

    expect(oidcRaw.Version).toBe('2012-10-17');
    for (const a of actions) expect(a).not.toContain('*');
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
