import { classifyGoogleFailure } from '../health/google-error-explainer';

// DSN-1/API-93, SPEC-4/R-06: nguyên nhân của một lỗi scope, đúng chữ của DSN-1/API-93. Google trả cùng một mã (400 invalid_grant) cho hộp thư thiếu và
// hộp thư bị khóa nên hai nguyên nhân này là một nhãn. `lỗi chưa phân loại` chỉ để lỗi không khớp mã nào vẫn hiện là lỗi, không bị gán nhầm.
export const SCOPE_FAILURE_CAUSES = {
  scopeUnauthorized: 'scope chưa ủy quyền',
  apiDisabled: 'API chưa bật',
  missingTokenCreator: 'thiếu quyền Token Creator',
  mailboxMissingOrSuspended: 'hộp thư thiếu hoặc bị khóa',
  unrecognized: 'lỗi chưa phân loại',
} as const;

export type ScopeFailureCause = (typeof SCOPE_FAILURE_CAUSES)[keyof typeof SCOPE_FAILURE_CAUSES];

// Dùng cùng bảng mã lỗi với health check delegation (google-error-explainer.ts): chỉ đọc (step, status, reason), không message hay token.
export function scopeFailureCause(error: unknown): ScopeFailureCause {
  switch (classifyGoogleFailure(error, { authorizedElsewhere: true }).kind) {
    case 'missing_scope':
    case 'delegation_unauthorized':
      return SCOPE_FAILURE_CAUSES.scopeUnauthorized;
    case 'api_disabled':
      return SCOPE_FAILURE_CAUSES.apiDisabled;
    case 'missing_token_creator':
      return SCOPE_FAILURE_CAUSES.missingTokenCreator;
    case 'user_missing_or_suspended':
      return SCOPE_FAILURE_CAUSES.mailboxMissingOrSuspended;
    default:
      return SCOPE_FAILURE_CAUSES.unrecognized;
  }
}
