// Mã luật ổn định để client (CMP-01) hiện và rẽ nhánh; DSN-1/RZ-04 không đặt tên nên TK-01 đặt ở đây.
export type Violation =
  | 'too_short'
  | 'too_long'
  | 'missing_lowercase'
  | 'missing_uppercase'
  | 'missing_digit'
  | 'missing_special'
  | 'control_character';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

// SPEC-1/R-04, DSN-1/RZ-04: một chính sách cho mọi đường đặt mật khẩu, thuần (không I/O), trả MỌI luật vi phạm theo thứ tự cố định.
// Độ dài đếm theo code point; đặc biệt là mọi ký tự không phải \p{L} hay \p{N} (nên dấu cách tính là đặc biệt); \p{Cc} bị cấm.
export function validatePasswordPolicy(pw: string): Violation[] {
  const length = [...pw].length;
  const violations: Violation[] = [];
  if (length < PASSWORD_MIN_LENGTH) violations.push('too_short');
  if (length > PASSWORD_MAX_LENGTH) violations.push('too_long');
  if (!/\p{Ll}/u.test(pw)) violations.push('missing_lowercase');
  if (!/\p{Lu}/u.test(pw)) violations.push('missing_uppercase');
  if (!/\p{Nd}/u.test(pw)) violations.push('missing_digit');
  if (!/[^\p{L}\p{N}]/u.test(pw)) violations.push('missing_special');
  if (/\p{Cc}/u.test(pw)) violations.push('control_character');
  return violations;
}
