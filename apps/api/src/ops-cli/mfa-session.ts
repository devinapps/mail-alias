import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// DSN-1/DEC-16: lệnh vận hành chạy bằng phiên IAM Identity Center (bắt buộc MFA, phiên ngắn hạn, không key dài hạn).
// Phiên Identity Center là role `AWSReservedSSO_*` được assume; mọi danh tính khác (IAM user với key dài hạn, role khác) bị coi là thiếu MFA.
export interface SessionIdentity {
  arn: string;
}

const IDENTITY_CENTER_SESSION = /^arn:aws:sts::\d{12}:assumed-role\/AWSReservedSSO_[^/]+\/[^/]+$/;

export function isMfaSession(identity: SessionIdentity): boolean {
  return IDENTITY_CENTER_SESSION.test(identity.arn);
}

// Danh tính của phiên AWS trên máy Operator, đọc bằng AWS CLI (profile, region theo môi trường của Operator).
export async function awsCliSessionIdentity(): Promise<SessionIdentity> {
  const { stdout } = await promisify(execFile)('aws', ['sts', 'get-caller-identity', '--output', 'json']);
  const arn = (JSON.parse(stdout) as { Arn?: unknown }).Arn;
  if (typeof arn !== 'string') throw new Error('caller identity without Arn');
  return { arn };
}
