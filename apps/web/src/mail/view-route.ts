// SPEC-3/T-03: năm view cố định. Chuỗi giao diện của khung mail nằm ở đây vì apps/web/src/i18n/vi.ts nằm ngoài Files của TK-16 (chuyển sang vi.ts khi có task được phép sửa).
export const mailViews = ['inbox', 'sent', 'spam', 'trash', 'imported'] as const;
export type MailView = (typeof mailViews)[number];

export const mailStrings = {
  navLabel: 'Các danh sách thư',
  viewLabels: { inbox: 'Inbox', sent: 'Sent', spam: 'Spam', trash: 'Trash', imported: 'Imported' } satisfies Record<MailView, string>,
  // SPEC-3/R-29: phiên admin nhận thông báo này thay cho mọi chức năng mail.
  adminNoMailbox: 'Tài khoản admin không có hộp thư.',
  // 403 dưới phiên alias không phải do admin (ví dụ CSRF, tường lửa): lỗi chung, thử lại được.
  forbiddenGeneric: 'Yêu cầu bị từ chối, chưa tải được hộp thư.',
  retry: 'Thử lại',
} as const;

// SPEC-3/R-03, DSN-1/RZ-47: tên view lạ (kể cả tên label Gmail hay khác chữ hoa) trở về Inbox; chỉ so khớp đúng năm giá trị.
export function parseView(raw: string | undefined): MailView {
  return mailViews.find((view) => view === raw) ?? 'inbox';
}

// Inbox giữ `/inbox` vì đó là trang chủ của alias (homePath trong auth/RequireSession).
export const viewPath = (view: MailView): string => (view === 'inbox' ? '/inbox' : `/mail/${view}`);
