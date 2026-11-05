export interface ForbiddenRecipients {
  alias: string;
  hub: string;
  calendarId: string;
}

// SPEC-8/R-07, DSN-2/RZ-07: người nhận dựng từ danh sách khách app giữ; loại địa chỉ alias, hub và calendar_id so sánh sau toLowerCase(), bỏ trùng.
export function calendarRecipients(guests: string[], forbidden: ForbiddenRecipients): string[] {
  const seen = new Set([forbidden.alias, forbidden.hub, forbidden.calendarId].map((address) => address.trim().toLowerCase()));
  const out: string[] = [];
  for (const guest of guests) {
    const key = guest.trim().toLowerCase();
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(guest.trim());
  }
  return out;
}
