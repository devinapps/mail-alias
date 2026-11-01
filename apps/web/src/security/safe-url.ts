// SPEC-4/R-15, DSN-1/RZ-91: địa chỉ từ server hay thư chỉ dùng được khi scheme là http, https (link thêm mailto). Không cắt khoảng trắng hay
// bỏ ký tự điều khiển: "java<TAB>script:" và " javascript:" không khớp nên bị chặn. Trả về undefined khi bị chặn.
const HTTP = /^https?:\/\//i;
const MAILTO = /^mailto:/i;

function isHttpUrl(value: string): boolean {
  if (!HTTP.test(value)) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function safeHref(value: string): string | undefined {
  return MAILTO.test(value) || isHttpUrl(value) ? value : undefined;
}

// Ảnh: chỉ http và https (không mailto, không data).
export function safeImageSrc(value: string): string | undefined {
  return isHttpUrl(value) ? value : undefined;
}
