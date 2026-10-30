import { AppError } from '../common/errors/error-codes';

// DSN-1/RZ-02: mọi nhánh thất bại của đăng nhập trả cùng một mã và cùng một thân; client (TK-21) dịch mã này ra câu tiếng Việt.
export const GENERIC_LOGIN_FAILURE_CODE = 'INVALID_CREDENTIALS';
// SPEC-1/R-12: bị khóa tạm thì 429; client dựng câu "Quá nhiều lần thử, thử lại sau N phút" từ details.lockMinutes (N là thời gian của chính khóa đã đặt).
export const TOO_MANY_ATTEMPTS_CODE = 'TOO_MANY_ATTEMPTS';
export const tooManyAttempts = (lockMinutes: number): AppError => new AppError(TOO_MANY_ATTEMPTS_CODE, 429, { lockMinutes });
export const genericLoginFailure = (): AppError => new AppError(GENERIC_LOGIN_FAILURE_CODE, 401);
