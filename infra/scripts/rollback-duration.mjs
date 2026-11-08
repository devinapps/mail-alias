#!/usr/bin/env node
// Đo thời gian rollback (PLAN-5/TK-49): từ lúc `begin` tới lúc version live đổi, ghi đạt hay không đạt SPEC-4/N-01.
//   node infra/scripts/rollback-duration.mjs --began-at=<ISO UTC> --live-at=<ISO UTC>
// In `rollback_seconds=<n>` và một dòng kết quả; thoát 0 cả khi không đạt (rollback đã xong, kết quả là bản ghi), 2 khi đầu
// vào sai.
const LIMIT_SECONDS = 15 * 60; // SPEC-4/N-01: ≤ 15 phút

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [key, ...rest] = a.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }),
);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const began = ISO.test(args['began-at'] ?? '') ? Date.parse(args['began-at']) : NaN;
const live = ISO.test(args['live-at'] ?? '') ? Date.parse(args['live-at']) : NaN;
if (Number.isNaN(began) || Number.isNaN(live) || live < began) {
  console.error('::error::rollback-duration cần --began-at và --live-at dạng YYYY-MM-DDTHH:MM:SSZ, live-at không trước began-at');
  process.exit(2);
}

const seconds = (live - began) / 1000;
console.log(`rollback_seconds=${seconds}`);
if (seconds <= LIMIT_SECONDS) {
  console.log('đạt SPEC-4/N-01');
} else {
  // SPEC-4/N-01: quá 15 phút được ghi là không đạt (SPEC-4/AC-10).
  console.log(`::warning::không đạt SPEC-4/N-01 (rollback ${seconds} giây, giới hạn ${LIMIT_SECONDS} giây)`);
}
