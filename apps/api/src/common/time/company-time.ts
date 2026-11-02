export interface CalendarTime {
  // Giờ địa phương không kèm độ lệch; Google hiểu nó theo `timeZone` bên dưới.
  dateTime: string;
  timeZone: string;
}

// SPEC-4/R-19, DSN-1/RZ-95, DSN-1/DM-44: thời gian lịch luôn kèm múi giờ công ty (`company.timezone`), nên múi giờ mặc định của hub không bao giờ
// được dùng. Hàm nhận múi giờ công ty từ người gọi (cấu hình) thay vì đọc hub; luồng tạo sự kiện thật chờ pha Calendar (Notes của PLAN-5).
export function toCalendarTime(localDate: string, localTime: string, companyTimezone: string): CalendarTime {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(localTime);
  if (!date || !time) throw new Error(`Ngày hoặc giờ sai dạng: ${localDate} ${localTime}`);
  // Ngày phải có thật trên lịch (2026-02-30 bị từ chối).
  if (new Date(`${localDate}T00:00:00Z`).toISOString().slice(0, 10) !== localDate) throw new Error(`Ngày không có thật: ${localDate}`);
  return { dateTime: `${localDate}T${localTime}:00`, timeZone: companyTimezone };
}
