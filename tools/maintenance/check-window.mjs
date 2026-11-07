#!/usr/bin/env node
// SPEC-4/R-10, DSN-1/RZ-86: kiểm một lần bảo trì có kế hoạch theo checklist vận hành.
// Dùng: `node check-window.mjs window.json holidays.json`; exit 0 khi đạt, 1 khi vi phạm.
// window.json: { start: ISO, end: ISO, noticeSentAt: ISO }.
// holidays.json: mảng "YYYY-MM-DD" do vận hành cập nhật hằng năm theo lịch nghỉ chính thức nhà nước công bố
// (gồm ngày nghỉ bù và các ngày nghỉ Tết); công cụ không mã hóa sẵn ngày lễ nào.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VN_OFFSET = 7 * HOUR; // giờ Việt Nam, UTC+7, không có giờ mùa hè
const NOTICE = 24 * HOUR;
const WORK_FROM = 8 * HOUR;
const WORK_TO = 18 * HOUR;

export function checkMaintenance({ start, end, noticeSentAt }, holidays) {
  const s = Date.parse(start);
  const e = Date.parse(end);
  const violations = [];

  // SPEC-4/R-10: báo trước ít nhất 24 giờ (thông báo theo SPEC-2/R-17)
  if (s - Date.parse(noticeSentAt) < NOTICE) violations.push('notice');

  // SPEC-4/R-10: không phần nào nằm trong 08:00–18:00 giờ Việt Nam của ngày làm việc
  const off = new Set(holidays);
  for (let day = Math.floor((s + VN_OFFSET) / DAY) * DAY - VN_OFFSET; day < e; day += DAY) {
    const date = new Date(day + VN_OFFSET);
    const weekday = date.getUTCDay();
    if (weekday === 0 || weekday === 6 || off.has(date.toISOString().slice(0, 10))) continue;
    if (s < day + WORK_TO && e > day + WORK_FROM) {
      violations.push('working-hours');
      break;
    }
  }

  return { ok: violations.length === 0, violations };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [windowPath, holidaysPath] = process.argv.slice(2);
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const result = checkMaintenance(read(windowPath), read(holidaysPath));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
