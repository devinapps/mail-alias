import { describe, expect, it } from 'vitest';
import { validatePasswordPolicy } from '../../src/auth/password-policy';

describe('validatePasswordPolicy', () => {
  it('SPEC-1/AC-06 "abc123" bị từ chối và nêu từng luật vi phạm: thiếu độ dài 8, thiếu chữ hoa, thiếu ký tự đặc biệt', () => {
    expect(validatePasswordPolicy('abc123')).toEqual(['too_short', 'missing_uppercase', 'missing_special']);
  });

  it('SPEC-1/AC-07 "Abcdefg1!" (9 ký tự) và "Abcdef1!" (8 ký tự) đều được chấp nhận', () => {
    expect(validatePasswordPolicy('Abcdefg1!')).toEqual([]);
    expect(validatePasswordPolicy('Abcdef1!')).toEqual([]);
  });

  it('SPEC-1/AC-50 "Abcdefg1_" được chấp nhận; "Abcdefg1é" thiếu ký tự đặc biệt vì "é" là chữ cái', () => {
    expect(validatePasswordPolicy('Abcdefg1_')).toEqual([]);
    expect(validatePasswordPolicy('Abcdefg1é')).toEqual(['missing_special']);
  });

  it('DSN-1/RZ-04 "Abcdefg!" chỉ thiếu chữ số', () => {
    expect(validatePasswordPolicy('Abcdefg!')).toEqual(['missing_digit']);
  });

  it('SPEC-1/AC-57 "Abcde1!" (7 ký tự, đủ 4 loại) bị từ chối vì thiếu độ dài 8', () => {
    expect(validatePasswordPolicy('Abcde1!')).toEqual(['too_short']);
  });

  it('SPEC-1/AC-63 "Abc def1" được chấp nhận; "Abcdef1!" nối tab bị từ chối vì chứa ký tự điều khiển', () => {
    expect(validatePasswordPolicy('Abc def1')).toEqual([]);
    expect(validatePasswordPolicy('Abcdef1!\t')).toEqual(['control_character']);
  });

  it('SPEC-1/AC-64 "Êbcdef1!" và "đABCDE1!" được chấp nhận; "ĐÊFGHI1!" bị từ chối vì thiếu chữ thường', () => {
    expect(validatePasswordPolicy('Êbcdef1!')).toEqual([]);
    expect(validatePasswordPolicy('đABCDE1!')).toEqual([]);
    expect(validatePasswordPolicy('ĐÊFGHI1!')).toEqual(['missing_lowercase']);
  });

  it('SPEC-1/AC-65 "Aa1!" nối 124 chữ "a" (128 ký tự) được chấp nhận; nối 125 chữ "a" (129 ký tự) bị từ chối vì vượt độ dài 128', () => {
    const at128 = 'Aa1!' + 'a'.repeat(124);
    const at129 = 'Aa1!' + 'a'.repeat(125);
    expect(at128).toHaveLength(128);
    expect(at129).toHaveLength(129);
    expect(validatePasswordPolicy(at128)).toEqual([]);
    expect(validatePasswordPolicy(at129)).toEqual(['too_long']);
  });

  it('DSN-1/RZ-04 độ dài đếm theo code point, không theo đơn vị UTF-16', () => {
    // "😀" là một code point nhưng hai đơn vị UTF-16.
    expect(validatePasswordPolicy('Abcde1😀')).toEqual(['too_short']);
    expect(validatePasswordPolicy('Abcdef1😀')).toEqual([]);
    expect(validatePasswordPolicy('Aa1' + '😀'.repeat(125))).toEqual([]);
    expect(validatePasswordPolicy('Aa1' + '😀'.repeat(126))).toEqual(['too_long']);
  });

  it('DSN-1/RZ-04 trả mọi luật vi phạm cùng lúc', () => {
    expect(validatePasswordPolicy('')).toEqual([
      'too_short',
      'missing_lowercase',
      'missing_uppercase',
      'missing_digit',
      'missing_special',
    ]);
    // NUL là \p{Cc}, không phải \p{L}/\p{N} nên vẫn tính là ký tự đặc biệt; luật cấm ký tự điều khiển bắt nó.
    expect(validatePasswordPolicy('\u0000')).toEqual([
      'too_short',
      'missing_lowercase',
      'missing_uppercase',
      'missing_digit',
      'control_character',
    ]);
  });
});
