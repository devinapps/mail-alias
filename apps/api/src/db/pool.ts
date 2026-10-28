import type { Logger } from 'pino';
import { Pool, type PoolConfig } from 'pg';
import { createLogger } from '../common/logging/logger';

export const DATABASE_URL_ENV = 'DATABASE_URL';

// Giá trị mặc định BẢO THỦ do kỹ sư chọn, không lấy từ spec nào: pool nhỏ, mọi chờ đều có hạn để lỗi hiện ra thay vì treo.
// Tăng khi đo được nhu cầu thật, qua tùy chọn của createPool.
export const POOL_DEFAULTS = {
  // Số kết nối tối đa. PHẢI lớn hơn số người cùng giữ khóa phiên (withSessionAdvisoryLock): mỗi người giữ trọn một kết nối
  // suốt fn, và nếu fn dùng withTransaction thì cần thêm một kết nối nữa. Nếu mọi kết nối đều bị người giữ khóa chiếm
  // và ai cũng chờ kết nối thứ hai thì không ai chạy tiếp được (deadlock); connectionTimeoutMillis chỉ biến nó thành lỗi.
  max: 10,
  // Chờ kết nối từ pool tối đa 5 giây rồi pool.connect() từ chối (mặc định của pg là chờ mãi).
  connectionTimeoutMillis: 5_000,
  // Kết nối rảnh quá 30 giây thì đóng.
  idleTimeoutMillis: 30_000,
  // Máy chủ hủy câu lệnh chạy quá 30 giây. Migration lớn có thể cần nhiều hơn: truyền statement_timeout riêng khi tạo pool.
  statement_timeout: 30_000,
  // Máy chủ kết thúc phiên bỏ dở giao dịch quá 60 giây, để giao dịch treo không giữ khóa mãi.
  idle_in_transaction_session_timeout: 60_000,
} as const;

export interface PoolOptions extends Omit<PoolConfig, 'connectionString'> {
  // Logger nhận lỗi kết nối (chỉ tên và thông điệp); mặc định là logger JSON ra stdout của ứng dụng.
  logger?: Logger;
}

const loggers = new WeakMap<Pool, Logger>();
let defaultLogger: Logger | undefined;

function loggerOf(pool: Pool): Logger {
  return loggers.get(pool) ?? (defaultLogger ??= createLogger());
}

function secretsOf(pool: Pool): string[] {
  const connectionString = pool.options?.connectionString;
  if (!connectionString) return [];
  const secrets = [connectionString];
  try {
    const { password } = new URL(connectionString);
    if (password) secrets.push(password, decodeURIComponent(password));
  } catch {
    // chuỗi kết nối không phải URL: chỉ che nguyên chuỗi
  }
  return secrets;
}

// Chỉ ghi TÊN và THÔNG ĐIỆP của lỗi, không ghi cả đối tượng lỗi (có thể mang cấu hình kết nối) và che chuỗi kết nối
// cùng mật khẩu nếu thông điệp lỡ chứa chúng.
export function logConnectionError(pool: Pool, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error;
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secretsOf(pool)) message = message.split(secret).join('[REDACTED]');
  loggerOf(pool).error({ errName: name, errMessage: message }, 'Lỗi kết nối PostgreSQL');
}

// Lỗi của kết nối rảnh trong pool (ví dụ máy chủ đóng kết nối) mà không có listener sẽ làm sập tiến trình.
// pg bỏ kết nối hỏng khỏi pool; câu truy vấn kế tiếp lấy kết nối mới. Lỗi được ghi log chứ không nuốt.
export function createPool(connectionString: string, { logger, ...options }: PoolOptions = {}): Pool {
  const pool = new Pool({ ...POOL_DEFAULTS, ...options, connectionString });
  if (logger) loggers.set(pool, logger);
  pool.on('error', (error) => logConnectionError(pool, error));
  return pool;
}

// Chuỗi kết nối chứa mật khẩu nên không nằm trong tệp cấu hình của repo (SPEC-4/R-05): đọc từ biến môi trường.
export function createPoolFromEnv(env: Record<string, string | undefined>, options: PoolOptions = {}): Pool {
  const connectionString = env[DATABASE_URL_ENV];
  if (!connectionString) {
    throw new Error(`Thiếu biến môi trường ${DATABASE_URL_ENV} (chuỗi kết nối PostgreSQL)`);
  }
  return createPool(connectionString, options);
}
