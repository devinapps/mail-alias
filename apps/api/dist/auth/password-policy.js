"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PASSWORD_MAX_LENGTH = exports.PASSWORD_MIN_LENGTH = void 0;
exports.validatePasswordPolicy = validatePasswordPolicy;
exports.PASSWORD_MIN_LENGTH = 8;
exports.PASSWORD_MAX_LENGTH = 128;
// SPEC-1/R-04, DSN-1/RZ-04: một chính sách cho mọi đường đặt mật khẩu, thuần (không I/O), trả MỌI luật vi phạm theo thứ tự cố định.
// Độ dài đếm theo code point; đặc biệt là mọi ký tự không phải \p{L} hay \p{N} (nên dấu cách tính là đặc biệt); \p{Cc} bị cấm.
function validatePasswordPolicy(pw) {
    const length = [...pw].length;
    const violations = [];
    if (length < exports.PASSWORD_MIN_LENGTH)
        violations.push('too_short');
    if (length > exports.PASSWORD_MAX_LENGTH)
        violations.push('too_long');
    if (!/\p{Ll}/u.test(pw))
        violations.push('missing_lowercase');
    if (!/\p{Lu}/u.test(pw))
        violations.push('missing_uppercase');
    if (!/\p{Nd}/u.test(pw))
        violations.push('missing_digit');
    if (!/[^\p{L}\p{N}]/u.test(pw))
        violations.push('missing_special');
    if (/\p{Cc}/u.test(pw))
        violations.push('control_character');
    return violations;
}
