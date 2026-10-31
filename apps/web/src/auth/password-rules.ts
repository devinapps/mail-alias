// Mã luật trùng với apps/api/src/auth/password-policy.ts (DSN-1/RZ-04): máy chủ trả các mã này, giao diện hiện và kiểm khi gõ bằng cùng danh sách.
export type PasswordRule = 'too_short' | 'too_long' | 'missing_lowercase' | 'missing_uppercase' | 'missing_digit' | 'missing_special' | 'control_character';

export const PASSWORD_RULES: readonly PasswordRule[] = ['too_short', 'too_long', 'missing_lowercase', 'missing_uppercase', 'missing_digit', 'missing_special', 'control_character'];

const MIN_LENGTH = 8;
const MAX_LENGTH = 128;

// SPEC-1/R-04: chỉ để hiện trạng thái khi gõ; máy chủ vẫn là nơi quyết định. Độ dài đếm theo code point; ký tự đặc biệt là mọi ký tự không phải \p{L} hay \p{N}.
export function validatePasswordRules(password: string): PasswordRule[] {
  const length = [...password].length;
  const violated: PasswordRule[] = [];
  if (length < MIN_LENGTH) violated.push('too_short');
  if (length > MAX_LENGTH) violated.push('too_long');
  if (!/\p{Ll}/u.test(password)) violated.push('missing_lowercase');
  if (!/\p{Lu}/u.test(password)) violated.push('missing_uppercase');
  if (!/\p{Nd}/u.test(password)) violated.push('missing_digit');
  if (!/[^\p{L}\p{N}]/u.test(password)) violated.push('missing_special');
  if (/\p{Cc}/u.test(password)) violated.push('control_character');
  return violated;
}
