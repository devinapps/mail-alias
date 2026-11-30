import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from '../../src/mail/html-sanitizer';
import { detectLogoType, MAX_LOGO_BYTES } from '../../src/mail/signature/logo';
import { sanitizeSignature } from '../../src/mail/signature/signature-sanitizer';

// PLAN-4/TK-70, DSN-1/RZ-102, RZ-103: bộ lọc chữ ký mở rộng allowlist của RZ-66; kiểm logo bằng magic bytes.
const SHA = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);
const LOGO_SRC = `/api/mail/signature/logo/${SHA}`;

const PASTE =
  '<script>alert(1)</script><p onclick="x()" style="font-size:40px">Lan</p><iframe src="https://e.com"></iframe>' +
  '<img src="https://x.com/a.png" alt="Logo X"><img src="/api/mail/signature/logo/' + OTHER + '" alt="Logo B">' +
  '<b>đậm</b> <a href="https://inapps.net">InApps</a> <a href="tel:+84901234567">gọi</a> <font color="rgb(255, 0, 0)">đỏ</font>';

describe('SPEC-3/AC-153 bộ lọc chữ ký (DSN-1/RZ-102)', () => {
  it('SPEC-3/AC-153 gỡ script, onclick, font-size, iframe, ảnh ngoài và logo của alias khác; ảnh ngoài thành chữ alt; giữ đậm, hai link và màu #ff0000; stripped true', () => {
    const { html, stripped } = sanitizeSignature(PASTE, SHA);
    expect(stripped).toBe(true);
    expect(html).not.toMatch(/script|onclick|font-size|iframe|<img|x\.com|alert/i);
    expect(html).toContain('Logo X');
    expect(html).toContain('<b>đậm</b>');
    expect(html).toContain('href="https://inapps.net"');
    expect(html).toContain('href="tel:+84901234567"');
    expect(html).toContain('<span style="color:#ff0000">đỏ</span>');
  });

  it('SPEC-3/AC-153 màu #rgb, rgb(), tên màu CSS và style="color:" đều xuất duy nhất dạng <span style="color:#rrggbb">, đổi định dạng không tính là stripped', () => {
    const cases: Array<[string, string]> = [
      ['<span style="color:#f00">a</span>', '<span style="color:#ff0000">a</span>'],
      ['<span style="color: rgb(0, 128, 255)">a</span>', '<span style="color:#0080ff">a</span>'],
      ['<font color="Red">a</font>', '<span style="color:#ff0000">a</span>'],
      ['<font color="#00FF00">a</font>', '<span style="color:#00ff00">a</span>'],
      ['<span style="color:rebeccapurple">a</span>', '<span style="color:#663399">a</span>'],
    ];
    for (const [input, expected] of cases) expect(sanitizeSignature(input, null), input).toEqual({ html: expected, stripped: false });
  });

  it('SPEC-3/AC-153 mọi khai báo style khác màu bị bỏ và tính stripped; màu không hợp lệ bị bỏ', () => {
    expect(sanitizeSignature('<span style="color:#00f;font-size:40px">a</span>', null)).toEqual({ html: '<span style="color:#0000ff">a</span>', stripped: true });
    expect(sanitizeSignature('<span style="color:expression(alert(1))">a</span>', null)).toEqual({ html: 'a', stripped: true });
    expect(sanitizeSignature('<span style="background:url(x)">a</span>', null).html).toBe('a');
  });

  it('SPEC-3/AC-153 không có gì bị bỏ thì stripped false', () => {
    expect(sanitizeSignature('<p><strong>Lan</strong> – <a href="mailto:l@example.com">mail</a></p>', null)).toEqual({
      html: '<p><strong>Lan</strong> – <a href="mailto:l@example.com" target="_blank" rel="noopener noreferrer">mail</a></p>',
      stripped: false,
    });
  });

  it('SPEC-3/AC-153 link javascript: không giữ href; tel: giữ', () => {
    expect(sanitizeSignature('<a href="javascript:alert(1)">x</a>', null).html).toBe('x');
    expect(sanitizeSignature('<a href="tel:+84901234567">x</a>', null).html).toContain('href="tel:+84901234567"');
  });

  it('SPEC-3/AC-153 img chỉ giữ khi src đúng nguyên chuỗi của logo hiện tại: query, host, .. hay sha khác thành alt', () => {
    expect(sanitizeSignature(`<img src="${LOGO_SRC}" alt="Logo">`, SHA)).toEqual({ html: `<img src="${LOGO_SRC}" alt="Logo" />`, stripped: false });
    for (const src of [`${LOGO_SRC}?x=1`, `https://evil.com${LOGO_SRC}`, `/api/mail/signature/logo/../${SHA}`, `/api/mail/signature/logo/${OTHER}`, `//evil.com/a.png`, 'cid:x', 'data:image/png;base64,AAAA']) {
      const result = sanitizeSignature(`<p>t</p><img src="${src}" alt="Alt &amp; 1">`, SHA);
      expect(result.html, src).toBe('<p>t</p>Alt &amp; 1');
      expect(result.stripped, src).toBe(true);
    }
    // Chưa có logo (hay đã xóa): ảnh logo cũ thành alt.
    expect(sanitizeSignature(`<img src="${LOGO_SRC}" alt="Logo">`, null)).toEqual({ html: 'Logo', stripped: true });
  });

  it('SPEC-3/AC-158 chữ ký chỉ có ký tự trắng, <p><br></p> hay phần tử rỗng là rỗng (html trả về là chuỗi rỗng); chỉ có logo thì không rỗng', () => {
    for (const html of ['', '   ', '<p><br></p>', '<p>&nbsp; </p><div></div>', '<p> </p>']) expect(sanitizeSignature(html, null).html, JSON.stringify(html)).toBe('');
    expect(sanitizeSignature(`<img src="${LOGO_SRC}" alt="">`, SHA).html).toContain('<img');
  });

  it('SPEC-3/AC-153 bộ lọc là allowlist của RZ-66 cộng ngoại lệ: phần tử RZ-66 giữ nguyên, thuộc tính event và class bị gỡ', () => {
    const input = '<h1 class="x">T</h1><ul><li>a</li></ul><table><tr><td id="i">c</td></tr></table>';
    expect(sanitizeSignature(input, null).html).toBe(sanitizeHtml(input));
  });
});

describe('SPEC-3/AC-154 kiểm logo bằng magic bytes (DSN-1/RZ-103)', () => {
  it('SPEC-3/AC-154 PNG 89 50 4E 47 và JPG FF D8 FF được nhận; GIF, SVG đổi đuôi và rỗng bị từ chối; trần là 204 800 byte', () => {
    expect(MAX_LOGO_BYTES).toBe(204_800);
    expect(detectLogoType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(detectLogoType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(detectLogoType(Buffer.from('GIF89a....'))).toBeNull();
    expect(detectLogoType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectLogoType(Buffer.alloc(0))).toBeNull();
  });
});
