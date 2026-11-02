import { describe, expect, it } from 'vitest';
import { toCalendarTime } from '../../src/common/time/company-time';

// PLAN-5/TK-32, SPEC-4/R-19, DSN-1/RZ-95, DSN-1/DM-44: thời gian lịch luôn mang múi giờ công ty, không bao giờ múi giờ mặc định của hub.
const COMPANY = 'Asia/Ho_Chi_Minh';

interface CalendarEvent {
  dateTime: string;
  timeZone?: string;
}

// Máy chủ lịch giả: sự kiện có `timeZone` thì hiểu theo múi giờ đó, không có thì hiểu theo múi giờ mặc định của hub (như Google Calendar).
const displayedInCompanyTime = (event: CalendarEvent, hubDefaultZone: string): string => {
  const zone = event.timeZone ?? hubDefaultZone;
  const [date, time] = event.dateTime.split('T') as [string, string];
  // Đổi giờ địa phương trong `zone` sang UTC rồi sang giờ công ty; chỉ cần hai múi giờ không có DST của bài thử.
  const offsetHours = { UTC: 0, 'Asia/Ho_Chi_Minh': 7 }[zone]!;
  const [h, m] = time.split(':').map(Number) as [number, number];
  const utc = new Date(`${date}T00:00:00Z`).getTime() + ((h - offsetHours) * 60 + m) * 60_000;
  return new Intl.DateTimeFormat('en-GB', { timeZone: COMPANY, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(utc);
};

describe('giờ công ty cho thời gian lịch', () => {
  it('SPEC-4/AC-56 sự kiện 09:00 giờ Việt Nam hiện 09:00 trên cả hub mặc định UTC và hub đặt giờ Việt Nam', () => {
    const time = toCalendarTime('2026-11-02', '09:00', COMPANY);

    expect(time).toEqual({ dateTime: '2026-11-02T09:00:00', timeZone: COMPANY });
    expect(displayedInCompanyTime(time, 'UTC')).toBe('09:00'); // hub H1
    expect(displayedInCompanyTime(time, COMPANY)).toBe('09:00'); // hub H2
    // Không có múi giờ thì hub UTC hiểu thành 16:00 giờ Việt Nam: đây là lỗi mà hàm này chặn.
    expect(displayedInCompanyTime({ dateTime: time.dateTime }, 'UTC')).toBe('16:00');
  });

  it('SPEC-4/AC-56 đổi múi giờ công ty thì timeZone đổi theo, giờ ngày giữ nguyên; không có chỗ nào để hub chen vào', () => {
    expect(toCalendarTime('2026-11-02', '09:00', 'UTC')).toEqual({ dateTime: '2026-11-02T09:00:00', timeZone: 'UTC' });
    expect(toCalendarTime.length).toBe(3);
  });

  it('SPEC-4/R-19 ngày hay giờ sai dạng bị từ chối, không đoán', () => {
    expect(() => toCalendarTime('02/11/2026', '09:00', COMPANY)).toThrow();
    expect(() => toCalendarTime('2026-11-02', '9h', COMPANY)).toThrow();
    expect(() => toCalendarTime('2026-02-30', '09:00', COMPANY)).toThrow();
    expect(() => toCalendarTime('2026-11-02', '24:00', COMPANY)).toThrow();
  });
});
