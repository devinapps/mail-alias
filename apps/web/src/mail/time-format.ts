import { currentStrings } from '../i18n';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function dateParts(date: Date, timeZone: string): { day: string; month: string; year: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return { day: part('day'), month: part('month'), year: part('year') };
}

// SPEC-3/R-07: thời gian đã qua làm tròn xuống; dưới 1 phút "vừa xong", dưới 60 phút "N phút trước", dưới 24 giờ
// "N giờ trước", còn lại "dd/mm" (thêm "/yyyy" khi khác năm), ngày tính theo múi giờ công ty (DSN-1/RZ-51), không theo
// múi giờ của trình duyệt. `now` được truyền vào để kết quả không phụ thuộc đồng hồ máy.
export function formatMailTime(iso: string, now: Date, timeZone: string): string {
  const then = new Date(iso);
  const elapsed = now.getTime() - then.getTime();
  if (Number.isNaN(elapsed)) return ''; // iso không hợp lệ: không ném để một dòng lỗi không làm hỏng cả danh sách
  // SPEC-5/R-18: nhãn theo ngôn ngữ đang chọn; ngày giữ dạng dd/mm ở cả hai ngôn ngữ.
  const t = currentStrings().time;
  if (elapsed < MINUTE_MS) return t.justNow; // gồm cả thư có giờ lệch tới tương lai do đồng hồ lệch
  if (elapsed < HOUR_MS) return t.minutesAgo(Math.floor(elapsed / MINUTE_MS));
  if (elapsed < DAY_MS) return t.hoursAgo(Math.floor(elapsed / HOUR_MS));
  const shown = dateParts(then, timeZone);
  const today = dateParts(now, timeZone);
  const dayMonth = `${shown.day}/${shown.month}`;
  return shown.year === today.year ? dayMonth : `${dayMonth}/${shown.year}`;
}
