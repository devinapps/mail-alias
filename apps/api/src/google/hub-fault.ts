import { GOOGLE_FLOW } from './google-flow';
import { ImpersonationDeniedError } from './impersonation-gate';
import { GoogleTokenError } from './token-provider';

export const HUB_FAULT_STEP = 'impersonation';

// SPEC-4/R-11, DSN-1/RZ-87: lỗi mức hub trên đường request của alias. Chỉ mang hub_id, bước và thời điểm gặp lỗi (started_at của sự cố).
export class HubFaultError extends Error {
  readonly code = 'hub_fault';
  readonly step = HUB_FAULT_STEP;
  readonly occurredAt = new Date();

  constructor(readonly hubId: string) {
    super(`Hub fault at step ${HUB_FAULT_STEP}`);
    this.name = 'HubFaultError';
  }
}

const DELEGATION_REASONS: ReadonlySet<string> = new Set(['invalid_grant', 'unauthorized_client']);

// SPEC-4/R-11, DSN-1/RZ-87: chỉ hai lỗi là lỗi hub: mạo danh hub thất bại (invalid_grant, unauthorized_client, signJwt bị từ chối vì thiếu
// Token Creator) và hub không tồn tại (cổng mạo danh không còn thấy hub trong danh sách hub). Gmail 5xx, lỗi mạng, lỗi theo thư hay alias thì không.
export function isHubFault(error: unknown): boolean {
  if (error instanceof ImpersonationDeniedError) return error.flow === GOOGLE_FLOW.hub;
  if (error instanceof GoogleTokenError) {
    if (error.step === 'token_exchange') return error.reason !== undefined && DELEGATION_REASONS.has(error.reason);
    if (error.step === 'sign_jwt') return error.status === 403;
  }
  return false;
}
