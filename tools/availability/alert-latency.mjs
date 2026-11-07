// Độ trễ cảnh báo của monitor bên ngoài (DSN-1/RZ-86), không phụ thuộc nhà cung cấp.
// Dùng: node tools/availability/alert-latency.mjs <downAt ISO> <alertAt ISO>
import { pathToFileURL } from 'node:url';

const N06_SECONDS = 5 * 60; // SPEC-4/N-06: ≤ 5 phút

// Xấu nhất: app ngừng ngay sau một lần kiểm đạt; lần lỗi thứ N bắt đầu sau N chu kỳ,
// chỉ kết luận lỗi khi hết thời gian chờ, rồi thư cảnh báo mất alertDeliverySeconds để tới.
export function worstCaseAlertAt(config, downAt) {
  const seconds =
    config.failuresBeforeAlert * config.intervalSeconds + config.timeoutSeconds + config.alertDeliverySeconds;
  return new Date(Date.parse(downAt) + seconds * 1000).toISOString();
}

// SPEC-4/R-10, SPEC-4/N-06: một lần cảnh báo thực tế đạt khi tới trong 5 phút kể từ lúc app ngừng.
export function recordAlert({ downAt, alertAt }) {
  const latencySeconds = (Date.parse(alertAt) - Date.parse(downAt)) / 1000;
  return { latencySeconds, pass: latencySeconds <= N06_SECONDS, target: 'SPEC-4/N-06' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [downAt, alertAt] = process.argv.slice(2);
  const r = recordAlert({ downAt, alertAt });
  console.log(JSON.stringify(r));
  process.exitCode = r.pass ? 0 : 1;
}
