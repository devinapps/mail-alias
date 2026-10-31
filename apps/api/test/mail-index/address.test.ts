import { describe, expect, it } from 'vitest';
import { extractAddresses, normalizeAddress, parseAddressList, sameAddress } from '../../src/mail-index/address';

describe('tách địa chỉ theo RFC 5322 (SPEC-3/R-02, DSN-1/RZ-46)', () => {
  it('SPEC-3/AC-04 chuỗi trong ngoặc kép của tên hiển thị không phải địa chỉ', () => {
    expect(parseAddressList('"a@x" <evil@y>')).toEqual(['evil@y']);
    expect(parseAddressList('ba@x')).toEqual(['ba@x']);
    expect(sameAddress('ba@x', 'a@x')).toBe(false);
  });

  it('SPEC-3/AC-05 gom địa chỉ từ mọi bản của header và từ cú pháp nhóm', () => {
    expect(extractAddresses(['c@x', 'a@x'])).toEqual(['c@x', 'a@x']);
    expect(parseAddressList('Team: a@x, b@x;')).toEqual(['a@x', 'b@x']);
  });

  it('SPEC-3/AC-05 so không phân biệt chữ hoa và bỏ khoảng trắng hai đầu', () => {
    expect(normalizeAddress('  A@X ')).toBe('a@x');
    expect(sameAddress('A@x', 'a@x')).toBe(true);
    expect(parseAddressList('Tên <A@X>, "Q, R" <B@x>')).toEqual(['a@x', 'b@x']);
  });

  it('SPEC-3/AC-04 dấu phẩy trong ngoặc kép, chú thích, nhóm rỗng và đầu vào hỏng không sinh địa chỉ giả', () => {
    expect(parseAddressList('"a@x, b@x" <evil@y>')).toEqual(['evil@y']);
    expect(parseAddressList('evil@y (a@x)')).toEqual(['evil@y']);
    expect(parseAddressList('Undisclosed:;')).toEqual([]);
    expect(parseAddressList('Team: a@x, b@x;, c@x')).toEqual(['a@x', 'b@x', 'c@x']);
    expect(parseAddressList('')).toEqual([]);
    expect(parseAddressList('không phải địa chỉ')).toEqual([]);
    expect(parseAddressList('"chưa đóng <a@x>')).toEqual([]);
  });

  it('SPEC-3/AC-04 ký tự điều khiển (NUL, tab, DEL) làm header hỏng, không địa chỉ nào được tin', () => {
    expect(parseAddressList('e@y\u0000')).toEqual([]);
    expect(parseAddressList('a@x, e\u0000@y')).toEqual([]);
    expect(parseAddressList('"e\u0000" <a@x>')).toEqual([]);
    expect(parseAddressList('e@\ty')).toEqual([]);
    expect(parseAddressList('e@y\u007f')).toEqual([]);
    expect(extractAddresses(['a@x', 'e@y\u0000'])).toEqual(['a@x']);
  });
});
