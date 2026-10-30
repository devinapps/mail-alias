import { Pool } from 'pg';

// Test dọn DB bằng DROP DATABASE ... WITH FORCE: kết nối rảnh còn lại của một Pool thô (tạo trong test, không qua createPool) bị cắt và Pool phát 'error'; không có
// bộ nghe thì thành uncaughtException làm vitest báo lỗi chưa xử lý dù mọi test đạt. Gắn bộ nghe mặc định cho mọi Pool ngay lần dùng đầu tiên.
const originalConnect = Pool.prototype.connect as (...args: unknown[]) => unknown;
Pool.prototype.connect = function patchedConnect(this: Pool, ...args: unknown[]) {
  if (this.listenerCount('error') === 0) this.on('error', () => undefined);
  return originalConnect.apply(this, args);
} as typeof Pool.prototype.connect;
