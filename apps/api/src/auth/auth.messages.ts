import { AppError } from '../common/errors/error-codes';

// DSN-1/RZ-02: mọi nhánh thất bại của đăng nhập trả cùng một mã và cùng một thân; client (TK-21) dịch mã này ra câu tiếng Việt.
export const GENERIC_LOGIN_FAILURE_CODE = 'INVALID_CREDENTIALS';
// SPEC-1/R-12: bị khóa tạm thì 429; client dựng câu "Quá nhiều lần thử, thử lại sau N phút" từ details.lockMinutes (N là thời gian của chính khóa đã đặt).
export const TOO_MANY_ATTEMPTS_CODE = 'TOO_MANY_ATTEMPTS';
export const tooManyAttempts = (lockMinutes: number): AppError => new AppError(TOO_MANY_ATTEMPTS_CODE, 429, { lockMinutes });
// SPEC-1/R-08 (a): alias không có hub dùng được (chưa gán, hub bị tắt hay bị gỡ); client dựng câu "chưa thiết lập đúng, liên hệ admin".
export const ACCOUNT_NOT_SET_UP_CODE = 'ACCOUNT_NOT_SET_UP';
export const accountNotSetUp = (): AppError => new AppError(ACCOUNT_NOT_SET_UP_CODE, 403);
// SPEC-1/R-08 (b), SPEC-4/R-11: hub mang dấu không truy cập được; thân lỗi chuẩn đã mang "Mã tham chiếu: <ID>" trong message, client dựng câu của R-11.
export const MAILBOX_UNAVAILABLE_CODE = 'MAILBOX_UNAVAILABLE';
export const mailboxUnavailable = (): AppError => new AppError(MAILBOX_UNAVAILABLE_CODE, 503);
// DSN-1/API-04, DSN-1/RZ-11: mật khẩu hiện tại sai là 400 mã riêng, không phải 401 (client xóa phiên khi gặp 401).
export const CURRENT_PASSWORD_INCORRECT_CODE = 'CURRENT_PASSWORD_INCORRECT';
export const currentPasswordIncorrect = (): AppError => new AppError(CURRENT_PASSWORD_INCORRECT_CODE, 400);
// SPEC-1/R-04: phản hồi nêu từng luật vi phạm (mã của password-policy.ts).
export const PASSWORD_POLICY_CODE = 'PASSWORD_POLICY';
export const passwordPolicyViolated = (violations: string[]): AppError => new AppError(PASSWORD_POLICY_CODE, 400, { violations });
// SPEC-1/R-11: mật khẩu mới trùng mật khẩu hiện tại.
export const PASSWORD_UNCHANGED_CODE = 'PASSWORD_UNCHANGED';
export const passwordUnchanged = (): AppError => new AppError(PASSWORD_UNCHANGED_CODE, 400);
export const genericLoginFailure = (): AppError => new AppError(GENERIC_LOGIN_FAILURE_CODE, 401);
