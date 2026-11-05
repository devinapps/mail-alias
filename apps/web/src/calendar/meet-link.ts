// Bản giống hệt apps/api/src/calendar/meet-link.ts; cả hai chạy cùng tệp mẫu độc (DSN-2/RZ-17).
const MEET_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

// SPEC-8/R-17: chỉ nhận mã trần hoặc link https host đúng meet.google.com, không user-info, path là mã; dựng link mới, bỏ mọi tham số.
export function meetLink(input: string): string | null {
  if (MEET_CODE.test(input)) return `https://meet.google.com/${input}`;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.host !== 'meet.google.com') return null;
  const code = url.pathname.slice(1);
  return MEET_CODE.test(code) ? `https://meet.google.com/${code}` : null;
}

// SPEC-8/R-17: số quay số và PIN chỉ giữ chữ số.
export function dialDigits(number: string, pin: string): { number: string; pin: string } {
  return { number: number.replace(/\D/g, ''), pin: pin.replace(/\D/g, '') };
}
