// Gmail trả `snippet` đã mã hóa HTML (&lt; &gt; &amp; &quot; &#39; và mã số). Dòng thư và kết quả tìm kiếm hiển thị snippet như chữ thường,
// nên giải mã một lần ở đây. Kết quả vẫn là chuỗi chữ, giao diện không bao giờ chèn nó như markup.
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };

export function decodeSnippet(value: string | undefined): string {
  if (value === undefined) return '';
  // Một lượt duy nhất: "&amp;lt;" thành "&lt;" chứ không thành "<".
  return value.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (whole, dec?: string, hex?: string, name?: string) => {
    if (name !== undefined) return NAMED[name] ?? whole;
    const code = dec !== undefined ? Number.parseInt(dec, 10) : Number.parseInt(hex ?? '', 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}
