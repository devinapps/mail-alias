"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.API_NAMES = void 0;
exports.classifyGoogleFailure = classifyGoogleFailure;
exports.explainGoogleFailure = explainGoogleFailure;
const impersonation_gate_1 = require("../google/impersonation-gate");
const token_provider_1 = require("../google/token-provider");
exports.API_NAMES = {
    adminSdk: 'Admin SDK API',
    groupsSettings: 'Groups Settings API',
    gmail: 'Gmail API',
    calendar: 'Google Calendar API',
    drive: 'Google Drive API',
    iamCredentials: 'IAM Service Account Credentials API',
};
const API_DISABLED_REASONS = new Set(['accessNotConfigured', 'SERVICE_DISABLED']);
function failureOf(error) {
    if (error instanceof token_provider_1.GoogleTokenError)
        return { step: error.step, status: error.status, reason: error.reason };
    // GoogleApiError và GmailApiError cùng mang (status, reason) nhưng chưa là một lớp (xem ghi chú ở google-errors.ts).
    const candidate = error;
    if (typeof candidate?.status === 'number' && typeof candidate.reason === 'string')
        return { status: candidate.status, reason: candidate.reason };
    return {};
}
// Mỗi lời giải thích có đúng một mã lỗi sinh ra nó:
// Thiếu role ký token: IAM signJwt trả 403 PERMISSION_DENIED (bước sign_jwt).
// User thiếu hoặc bị khóa: điểm cuối OAuth trả 400 invalid_grant (bước token_exchange).
// Thiếu scope và delegation chưa ủy quyền: điểm cuối OAuth trả 400 unauthorized_client (bước token_exchange), phân theo `authorizedElsewhere`.
// API chưa bật: 403 accessNotConfigured của API Google (hoặc 403 SERVICE_DISABLED của IAM Credentials ở bước sign_jwt).
// Chỉ đọc (step, status, reason): không có message, thân phản hồi hay token nào đi vào lời giải thích.
function classifyGoogleFailure(error, context) {
    const { step, status, reason } = failureOf(error);
    if (step === 'sign_jwt' && status === 403 && reason === 'PERMISSION_DENIED')
        return { kind: 'missing_token_creator' };
    if (step === 'sign_jwt' && status === 403 && reason === 'SERVICE_DISABLED')
        return { kind: 'api_disabled', api: exports.API_NAMES.iamCredentials };
    if (step === 'token_exchange' && status === 400 && reason === 'invalid_grant')
        return { kind: 'user_missing_or_suspended' };
    if (step === 'token_exchange' && status === 400 && reason === 'unauthorized_client') {
        return { kind: context.authorizedElsewhere ? 'missing_scope' : 'delegation_unauthorized' };
    }
    if (step === undefined && status === 403 && reason !== undefined && API_DISABLED_REASONS.has(reason))
        return { kind: 'api_disabled' };
    return { kind: 'unrecognized' };
}
// `api` là API bị tắt (do bước kiểm API biết scope thuộc API nào); lỗi IAM Credentials tự mang tên API của nó.
function explainGoogleFailure(error, context, api) {
    const classified = classifyGoogleFailure(error, context);
    const scope = context.scope ?? 'scope đang kiểm';
    const mailbox = context.mailbox ?? 'hộp thư đang kiểm';
    switch (classified.kind) {
        case 'missing_scope':
            return {
                kind: 'missing_scope',
                text: `Lỗi thiếu scope: scope ${scope} chưa được ủy quyền cho service account trong domain-wide delegation. Cách sửa: trong Admin console của Workspace (Bảo mật, Kiểm soát API, Ủy quyền trên toàn miền) thêm scope ${scope} vào client của service account, rồi chạy lại health check.`,
            };
        case 'delegation_unauthorized':
            return {
                kind: 'delegation_unauthorized',
                text: `Lỗi delegation chưa ủy quyền: service account chưa được ủy quyền trên toàn miền cho scope nào (scope ${scope} bị từ chối như mọi scope khác). Cách sửa: trong Admin console của Workspace bật Ủy quyền trên toàn miền cho client của service account và thêm các scope cần dùng, rồi chạy lại health check.`,
            };
        case 'missing_token_creator':
            return {
                kind: 'missing_token_creator',
                text: 'Lỗi thiếu role ký token: danh tính của backend chưa có quyền iam.serviceAccounts.signJwt trên service account. Cách sửa: trong IAM của Google Cloud cấp role Service Account Token Creator trên service account cho danh tính WIF của môi trường này, rồi chạy lại health check.',
            };
        case 'user_missing_or_suspended':
            return {
                kind: 'user_missing_or_suspended',
                text: `Lỗi user thiếu hoặc bị khóa: user ${mailbox} không có hoặc đang bị khóa trên Google nên không mạo danh được. Cách sửa: trong Admin console kiểm tra user ${mailbox} còn tồn tại và chưa bị khóa (suspended), mở khóa hoặc tạo lại nếu cần, rồi chạy lại health check.`,
            };
        case 'api_disabled': {
            const name = classified.api ?? api ?? 'API của Google';
            return {
                kind: 'api_disabled',
                text: `Lỗi API chưa bật: ${name} chưa được bật trong project Google Cloud của service account. Cách bật: trong Google Cloud console (APIs & Services, Library) bật ${name} cho project đó, rồi chạy lại health check.`,
            };
        }
        default: {
            const { step, status, reason } = failureOf(error);
            const detail = [step, status === undefined ? undefined : String(status), reason].filter((part) => part !== undefined).join(' ');
            const denied = error instanceof impersonation_gate_1.ImpersonationDeniedError ? ' (cổng mạo danh của backend từ chối)' : '';
            return {
                kind: 'unrecognized',
                text: `Lỗi chưa phân loại${denied}${detail === '' ? '' : `: ${detail}`}. Cách xử lý: xem log của backend theo thời điểm chạy health check.`,
            };
        }
    }
}
