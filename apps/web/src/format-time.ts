// Máy chủ trả ISO UTC; hiện giờ công ty "HH:mm DD/MM/YYYY" như câu của thông báo đặt lại (múi giờ cố định của công ty, SPEC-1/R-15).
const COMPANY_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export function formatCompanyTime(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: COMPANY_TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('hour')}:${part('minute')} ${part('day')}/${part('month')}/${part('year')}`;
}
