import { SESv2Client } from '@aws-sdk/client-sesv2';
import type { Pool } from 'pg';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service';
import { signAwsRequestV4 } from '../google/federated-token';
import { withTransaction } from '../db/transaction';
import type { JobContext, JobDefinition } from './job-registry';

export interface ParameterHistoryPage {
  Parameters?: { Version?: number; Value?: string; LastModifiedUser?: string }[];
  NextToken?: string;
}

// Phần SSM mà job dùng: đúng GetParameterHistory (role IAM của EC2 chỉ có GetParameter và GetParameterHistory, DSN-1/RZ-99).
export interface SwitchHistorySource {
  history(name: string, nextToken?: string): Promise<ParameterHistoryPage>;
}

const SSM_TIMEOUT_MS = 8_000;

// Ký SigV4 bằng chuỗi nhà cung cấp mặc định của AWS SDK (role IAM của EC2), cùng cách với createSsmClient của mail.module.ts:
// image của worker không có AWS CLI và repo không có @aws-sdk/client-ssm.
export function createSsmHistorySource(region: string): SwitchHistorySource {
  const provider = new SESv2Client({ region }).config.credentials;
  const endpoint = new URL(process.env.AWS_ENDPOINT_URL_SSM ?? `https://ssm.${region}.amazonaws.com/`);
  const host = endpoint.host;
  return {
    async history(name, nextToken) {
      const { accessKeyId, secretAccessKey, sessionToken } = await provider();
      const payload = JSON.stringify(nextToken === undefined ? { Name: name } : { Name: name, NextToken: nextToken });
      const headers: Record<string, string> = { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AmazonSSM.GetParameterHistory' };
      if (sessionToken !== undefined && sessionToken !== '') headers['x-amz-security-token'] = sessionToken;
      const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
      const { authorization } = signAwsRequestV4({ method: 'POST', host, path: '/', query: '', headers, payload, region, service: 'ssm', credentials: { accessKeyId, secretAccessKey }, amzDate });
      const response = await fetch(endpoint.href, {
        method: 'POST',
        headers: { ...headers, host, 'x-amz-date': amzDate, authorization },
        body: payload,
        redirect: 'error',
        signal: AbortSignal.timeout(SSM_TIMEOUT_MS),
      });
      // DSN-1/RZ-99: tham số chưa từng được tạo thì chưa có lần đổi nào; trả lịch sử rỗng thay vì lỗi mỗi phút.
      if (response.status === 400 && ((await response.clone().json().catch(() => ({}))) as { __type?: string }).__type === 'ParameterNotFound') return { Parameters: [] };
      if (!response.ok) throw Object.assign(new Error('SSM refused'), { name: `SsmHttp${response.status}` });
      return (await response.json()) as ParameterHistoryPage;
    },
  };
}

// SPEC-4/R-23, DSN-1/RZ-99: mỗi phút đọc lịch sử phiên bản của công tắc; mỗi phiên bản chưa ghi thì ghi đúng một audit
// `invite_proof_switch_changed` với actor là LastModifiedUser của phiên bản. Không chạy bù: lượt kế đọc lại cả lịch sử.
export class InviteProofAuditJob implements JobDefinition {
  readonly name = 'invite-proof-audit';
  readonly schedule = '* * * * *';
  readonly catchUp = false;

  constructor(
    private readonly pool: Pool,
    private readonly audit: AuditService,
    private readonly ssm: SwitchHistorySource,
    private readonly parameterName: string,
  ) {}

  async run({ logger }: JobContext): Promise<void> {
    let recorded = 0;
    let nextToken: string | undefined;
    do {
      const page = await this.ssm.history(this.parameterName, nextToken);
      for (const entry of page.Parameters ?? []) {
        const { Version: version, Value: value, LastModifiedUser: actor } = entry;
        if (typeof version !== 'number' || typeof value !== 'string' || typeof actor !== 'string' || actor === '') {
          throw new Error('GetParameterHistory trả phiên bản thiếu Version, Value hay LastModifiedUser');
        }
        // SPEC-4/R-23: khóa chính theo số phiên bản và audit cùng một giao dịch, nên chạy lại không ghi trùng.
        const inserted = await withTransaction(this.pool, async (tx) => {
          const row = await tx.query('INSERT INTO invite_proof_switch_version (version) VALUES ($1) ON CONFLICT (version) DO NOTHING RETURNING version', [version]);
          if (row.rowCount === 0) return false;
          // SPEC-4/R-23: actor chỉ lấy từ LastModifiedUser (danh tính của phiên ghi SSM), không nhận từ đâu khác.
          await this.audit.append({ actor, target: this.parameterName, action: AUDIT_ACTIONS.inviteProofSwitchChanged, result: value }, tx);
          return true;
        });
        if (inserted) recorded += 1;
      }
      nextToken = page.NextToken;
    } while (nextToken !== undefined);
    if (recorded > 0) logger.info({ recorded }, 'Đã ghi audit đổi công tắc bằng chứng mời mail');
  }
}
