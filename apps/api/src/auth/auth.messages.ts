import { AppError } from '../common/errors/error-codes';

// DSN-1/RZ-02: mọi nhánh thất bại của đăng nhập trả cùng một mã và cùng một thân; client (TK-21) dịch mã này ra câu tiếng Việt.
export const GENERIC_LOGIN_FAILURE_CODE = 'INVALID_CREDENTIALS';
export const genericLoginFailure = (): AppError => new AppError(GENERIC_LOGIN_FAILURE_CODE, 401);
