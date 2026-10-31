// SPEC-3/R-23, DSN-1/RZ-67: phân loại link trong thư. Link tới file Drive, Docs hoặc Sheets (chỉ trên google.com và subdomain của nó) mở trong
// trình xem Drive của app; link http, https, mailto khác mở như link ngoài; mọi scheme còn lại bị chặn (SPEC-3/R-22, DSN-1/RZ-91).
export type LinkTarget = { kind: 'drive'; href: string } | { kind: 'external'; href: string } | { kind: 'blocked' };

// Địa chỉ trình xem Drive của app. SPEC-3, DSN-1 và PLAN chưa nêu route này (SPEC/DSN của Drive chưa có): đây là giá trị tạm, đổi ở một chỗ khi
// task trình xem Drive chọn route thật.
export const DRIVE_VIEWER_PATH = '/drive/view';

// Host Drive, Docs, Sheets: đều là subdomain của google.com. So khớp nguyên host (đã tách bằng URL, nên "docs.google.com@evil.test",
// "docs.google.com.evil.test" hay "docs.google.com." đều không khớp).
const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com', 'sheets.google.com']);

export function resolveLink(href: string): LinkTarget {
  // Không cắt khoảng trắng hay bỏ ký tự điều khiển: "java<TAB>script:" không phải URL http nào nên rơi vào blocked.
  if (/^mailto:/i.test(href)) return { kind: 'external', href };
  if (!/^https?:\/\//i.test(href)) return { kind: 'blocked' };
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { kind: 'blocked' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { kind: 'blocked' };
  // SPEC-3/R-23: host phải đúng là một host Drive của google.com; host chỉ có chuỗi "google.com" ở giữa không tính.
  if (DRIVE_HOSTS.has(url.hostname)) return { kind: 'drive', href: `${DRIVE_VIEWER_PATH}?url=${encodeURIComponent(href)}` };
  return { kind: 'external', href };
}
