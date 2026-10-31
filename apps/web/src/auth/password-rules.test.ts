import { describe, expect, it } from 'vitest';
import { validatePasswordRules } from './password-rules';

// Cùng bảng ví dụ với apps/api/test/auth/password-policy.test.ts (PLAN-2/TK-01): hai nơi phải cho cùng kết quả (DSN-1/RZ-04).
describe('luật mật khẩu phía trình duyệt', () => {
  it('SPEC-1/AC-06 "abc123" thiếu độ dài 8, thiếu chữ hoa, thiếu ký tự đặc biệt', () => {
    expect(validatePasswordRules('abc123')).toEqual(['too_short', 'missing_uppercase', 'missing_special']);
  });

  it('SPEC-1/AC-07 "Abcdefg1!" (9 ký tự) và "Abcdef1!" (8 ký tự) đều đạt', () => {
    expect(validatePasswordRules('Abcdefg1!')).toEqual([]);
    expect(validatePasswordRules('Abcdef1!')).toEqual([]);
  });

  it('SPEC-1/AC-50 "Abcdefg1_" đạt; "Abcdefg1é" thiếu ký tự đặc biệt vì "é" là chữ cái', () => {
    expect(validatePasswordRules('Abcdefg1_')).toEqual([]);
    expect(validatePasswordRules('Abcdefg1é')).toEqual(['missing_special']);
  });

  it('DSN-1/RZ-04 "Abcdefg!" chỉ thiếu chữ số', () => {
    expect(validatePasswordRules('Abcdefg!')).toEqual(['missing_digit']);
  });

  it('SPEC-1/AC-57 "Abcde1!" (7 ký tự) thiếu độ dài 8', () => {
    expect(validatePasswordRules('Abcde1!')).toEqual(['too_short']);
  });

  it('SPEC-1/AC-63 "Abc def1" đạt; "Abcdef1!" nối tab chứa ký tự điều khiển', () => {
    expect(validatePasswordRules('Abc def1')).toEqual([]);
    expect(validatePasswordRules('Abcdef1!\t')).toEqual(['control_character']);
  });

  it('SPEC-1/AC-64 "Êbcdef1!" và "đABCDE1!" đạt; "ĐÊFGHI1!" thiếu chữ thường', () => {
    expect(validatePasswordRules('Êbcdef1!')).toEqual([]);
    expect(validatePasswordRules('đABCDE1!')).toEqual([]);
    expect(validatePasswordRules('ĐÊFGHI1!')).toEqual(['missing_lowercase']);
  });

  it('SPEC-1/AC-65 128 ký tự đạt, 129 ký tự vượt độ dài 128', () => {
    expect(validatePasswordRules('Aa1!' + 'a'.repeat(124))).toEqual([]);
    expect(validatePasswordRules('Aa1!' + 'a'.repeat(125))).toEqual(['too_long']);
  });

  it('DSN-1/RZ-04 độ dài đếm theo code point, không theo đơn vị UTF-16', () => {
    expect(validatePasswordRules('Abcde1😀')).toEqual(['too_short']);
    expect(validatePasswordRules('Abcdef1😀')).toEqual([]);
    expect(validatePasswordRules('Aa1' + '😀'.repeat(126))).toEqual(['too_long']);
  });

  it('DSN-1/RZ-04 chuỗi rỗng vi phạm mọi luật theo thứ tự cố định', () => {
    expect(validatePasswordRules('')).toEqual(['too_short', 'missing_lowercase', 'missing_uppercase', 'missing_digit', 'missing_special']);
  });
});
