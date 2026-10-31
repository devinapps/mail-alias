"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.genericLoginFailure = exports.passwordUnchanged = exports.PASSWORD_UNCHANGED_CODE = exports.passwordPolicyViolated = exports.PASSWORD_POLICY_CODE = exports.currentPasswordIncorrect = exports.CURRENT_PASSWORD_INCORRECT_CODE = exports.mailboxUnavailable = exports.MAILBOX_UNAVAILABLE_CODE = exports.accountNotSetUp = exports.ACCOUNT_NOT_SET_UP_CODE = exports.tooManyAttempts = exports.TOO_MANY_ATTEMPTS_CODE = exports.GENERIC_LOGIN_FAILURE_CODE = void 0;
const error_codes_1 = require("../common/errors/error-codes");
// DSN-1/RZ-02: mọi nhánh thất bại của đăng nhập trả cùng một mã và cùng một thân; client (TK-21) dịch mã này ra câu tiếng Việt.
exports.GENERIC_LOGIN_FAILURE_CODE = 'INVALID_CREDENTIALS';
// SPEC-1/R-12: bị khóa tạm thì 429; client dựng câu "Quá nhiều lần thử, thử lại sau N phút" từ details.lockMinutes (N là thời gian của chính khóa đã đặt).
exports.TOO_MANY_ATTEMPTS_CODE = 'TOO_MANY_ATTEMPTS';
const tooManyAttempts = (lockMinutes) => new error_codes_1.AppError(exports.TOO_MANY_ATTEMPTS_CODE, 429, { lockMinutes });
exports.tooManyAttempts = tooManyAttempts;
// SPEC-1/R-08 (a): alias không có hub dùng được (chưa gán, hub bị tắt hay bị gỡ); client dựng câu "chưa thiết lập đúng, liên hệ admin".
exports.ACCOUNT_NOT_SET_UP_CODE = 'ACCOUNT_NOT_SET_UP';
const accountNotSetUp = () => new error_codes_1.AppError(exports.ACCOUNT_NOT_SET_UP_CODE, 403);
exports.accountNotSetUp = accountNotSetUp;
// SPEC-1/R-08 (b), SPEC-4/R-11: hub mang dấu không truy cập được; thân lỗi chuẩn đã mang "Mã tham chiếu: <ID>" trong message, client dựng câu của R-11.
exports.MAILBOX_UNAVAILABLE_CODE = 'MAILBOX_UNAVAILABLE';
const mailboxUnavailable = () => new error_codes_1.AppError(exports.MAILBOX_UNAVAILABLE_CODE, 503);
exports.mailboxUnavailable = mailboxUnavailable;
// DSN-1/API-04, DSN-1/RZ-11: mật khẩu hiện tại sai là 400 mã riêng, không phải 401 (client xóa phiên khi gặp 401).
exports.CURRENT_PASSWORD_INCORRECT_CODE = 'CURRENT_PASSWORD_INCORRECT';
const currentPasswordIncorrect = () => new error_codes_1.AppError(exports.CURRENT_PASSWORD_INCORRECT_CODE, 400);
exports.currentPasswordIncorrect = currentPasswordIncorrect;
// SPEC-1/R-04: phản hồi nêu từng luật vi phạm (mã của password-policy.ts).
exports.PASSWORD_POLICY_CODE = 'PASSWORD_POLICY';
const passwordPolicyViolated = (violations) => new error_codes_1.AppError(exports.PASSWORD_POLICY_CODE, 400, { violations });
exports.passwordPolicyViolated = passwordPolicyViolated;
// SPEC-1/R-11: mật khẩu mới trùng mật khẩu hiện tại.
exports.PASSWORD_UNCHANGED_CODE = 'PASSWORD_UNCHANGED';
const passwordUnchanged = () => new error_codes_1.AppError(exports.PASSWORD_UNCHANGED_CODE, 400);
exports.passwordUnchanged = passwordUnchanged;
const genericLoginFailure = () => new error_codes_1.AppError(exports.GENERIC_LOGIN_FAILURE_CODE, 401);
exports.genericLoginFailure = genericLoginFailure;
