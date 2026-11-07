import { liveStrings } from '../i18n';

// SPEC-3/T-03: năm view cố định. Chữ của khung mail ở i18n (PLAN-6/TK-25), đọc theo ngôn ngữ đang chọn.
export const mailViews = ['inbox', 'sent', 'spam', 'trash', 'imported'] as const;
export type MailView = (typeof mailViews)[number];

export const mailStrings = liveStrings((s) => s.mailView);

// SPEC-3/R-03, DSN-1/RZ-47: tên view lạ (kể cả tên label Gmail hay khác chữ hoa) trở về Inbox; chỉ so khớp đúng năm giá trị.
export function parseView(raw: string | undefined): MailView {
  return mailViews.find((view) => view === raw) ?? 'inbox';
}

// Inbox giữ `/inbox` vì đó là trang chủ của alias (homePath trong auth/RequireSession).
export const viewPath = (view: MailView): string => (view === 'inbox' ? '/inbox' : `/mail/${view}`);
