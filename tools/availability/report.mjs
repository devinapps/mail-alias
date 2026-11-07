#!/usr/bin/env node
// SPEC-4/R-10, SPEC-4/N-05, DSN-1/RZ-86: độ sẵn sàng hằng tháng của từng chức năng từ kết quả kiểm theo phút
// của monitor bên ngoài. Dùng: `node report.mjs input.json`; exit 0 khi mọi chức năng đạt, 1 khi có chức năng không đạt.
// Đầu vào: { month: "YYYY-MM", checks: { <chức năng>: [{ at: ISO, ok: bool }] }, maintenance: [{ start: ISO, end: ISO }] }.
// Phút không có kết quả lỗi được coi là sẵn sàng.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TARGET = 99.5; // SPEC-4/N-05
const MINUTE = 60_000;

const minuteOf = (iso) => Math.floor(Date.parse(iso) / MINUTE);

export function monthlyReport({ month, checks, maintenance = [] }) {
  const [y, m] = month.split('-').map(Number);
  const from = Date.UTC(y, m - 1, 1) / MINUTE;
  const to = Date.UTC(y, m, 1) / MINUTE;
  const totalMinutes = to - from;

  // SPEC-4/R-10: thời gian bảo trì có kế hoạch không được trừ, nên đếm là gián đoạn (PLAN-5 Notes về DSN-1/RZ-86).
  const maintenanceMinutes = new Set();
  for (const w of maintenance) {
    for (let t = Math.max(minuteOf(w.start), from); t < Math.min(minuteOf(w.end), to); t++) maintenanceMinutes.add(t);
  }

  const functions = {};
  for (const [name, results] of Object.entries(checks)) {
    const down = new Set(maintenanceMinutes);
    for (const r of results) {
      const t = minuteOf(r.at);
      if (!r.ok && t >= from && t < to) down.add(t);
    }
    const availability = Math.round(((totalMinutes - down.size) / totalMinutes) * 1e6) / 1e4;
    functions[name] = { downMinutes: down.size, availability, pass: availability >= TARGET };
  }
  return { month, totalMinutes, functions, pass: Object.values(functions).every((f) => f.pass) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = monthlyReport(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}
