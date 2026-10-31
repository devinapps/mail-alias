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

  it('SPEC-3/AC-04 khoảng trắng trong quoted local-part được giữ nguyên và sameAddress không bỏ chúng', () => {
    const [leading] = parseAddressList('" a"@x');
    const [trailing] = parseAddressList('"a "@x');
    expect(leading).toBe(' a@x');
    expect(trailing).toBe('a @x');
    expect(sameAddress(leading!, 'a@x')).toBe(false);
    expect(sameAddress(trailing!, 'a@x')).toBe(false);
    expect(sameAddress(leading!, trailing!)).toBe(false);
    expect(parseAddressList('"a"@x')).toEqual(['a@x']);
  });

  it('SPEC-3/AC-04 ký tự điều khiển (NUL, DEL) làm header hỏng, không địa chỉ nào được tin', () => {
    expect(parseAddressList('e@y\u0000')).toEqual([]);
    expect(parseAddressList('a@x, e\u0000@y')).toEqual([]);
    expect(parseAddressList('"e\u0000" <a@x>')).toEqual([]);
    expect(parseAddressList('e@y\u007f')).toEqual([]);
    expect(parseAddressList('e@y\u0001')).toEqual([]);
    expect(extractAddresses(['a@x', 'e@y\u0000'])).toEqual(['a@x']);
  });

  it('SPEC-3/AC-04 tab và gấp dòng CRLF ngoài địa chỉ là khoảng trắng hợp lệ', () => {
    expect(parseAddressList('Tên\t<a@x>')).toEqual(['a@x']);
    expect(parseAddressList('a@x,\tb@x')).toEqual(['a@x', 'b@x']);
    expect(parseAddressList('Tên\r\n <a@x>,\r\n\tb@x')).toEqual(['a@x', 'b@x']);
    expect(parseAddressList('e@\ty')).toEqual(['e@y']);
  });

  it('SPEC-3/AC-04 tab, CR, LF bên trong atom, chuỗi ngoặc kép, comment, domain-literal hoặc gấp dòng sai cú pháp làm header hỏng', () => {
    expect(parseAddressList('e\tf@y')).toEqual([]);
    expect(parseAddressList('"e\tf" <a@x>')).toEqual([]);
    expect(parseAddressList('a@x (c\td)')).toEqual([]);
    expect(parseAddressList('a@[1\t2]')).toEqual([]);
    expect(parseAddressList('"e\r\n f" <a@x>')).toEqual([]);
    expect(parseAddressList('a@x\rb@x')).toEqual([]);
    expect(parseAddressList('a@x\nb@x')).toEqual([]);
    expect(parseAddressList('a@x\r\nb@x')).toEqual([]);
  });
});
