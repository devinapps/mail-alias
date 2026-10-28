import { Pool, type PoolConfig } from 'pg';

export const DATABASE_URL_ENV = 'DATABASE_URL';

// Lỗi của kết nối rảnh trong pool (ví dụ máy chủ đóng kết nối) mà không có listener sẽ làm sập tiến trình.
// pg bỏ kết nối hỏng khỏi pool; câu truy vấn kế tiếp lấy kết nối mới.
export function createPool(connectionString: string, options: Omit<PoolConfig, 'connectionString'> = {}): Pool {
  const pool = new Pool({ ...options, connectionString });
  pool.on('error', () => undefined);
  return pool;
}

// Chuỗi kết nối chứa mật khẩu nên không nằm trong tệp cấu hình của repo (SPEC-4/R-05): đọc từ biến môi trường.
export function createPoolFromEnv(env: Record<string, string | undefined>): Pool {
  const connectionString = env[DATABASE_URL_ENV];
  if (!connectionString) {
    throw new Error(`Thiếu biến môi trường ${DATABASE_URL_ENV} (chuỗi kết nối PostgreSQL)`);
  }
  return createPool(connectionString);
}
