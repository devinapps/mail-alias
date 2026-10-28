import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

declare const txBrand: unique symbol;

// Chỉ withTransaction tạo được Tx, nên advisoryXactLock và selectForUpdate không thể gọi ngoài giao dịch
// (ngoài giao dịch khóa xact nhả ngay sau câu lệnh, tức là không khóa gì).
export interface Tx {
  readonly [txBrand]: true;
  query<R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
}

export class LockBusyError extends Error {
  constructor() {
    super('Khóa dòng đang bận');
    this.name = 'LockBusyError';
  }
}

const LOCK_NOT_AVAILABLE = '55P03';

// Pool chỉ nghe lỗi của kết nối rảnh. Kết nối đang cho mượn mà bị cắt khi không có câu lệnh nào chạy (ví dụ trong lúc
// fn làm việc khác) sẽ phát 'error' không ai nghe và làm sập tiến trình; lỗi vẫn hiện ở câu lệnh kế tiếp.
const ignoreClientError = (): void => undefined;

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}

// BEGIN, chạy fn, COMMIT; fn ném lỗi (hay COMMIT lỗi) thì ROLLBACK rồi ném lại đúng lỗi đó.
// Kết nối luôn được trả về pool; nếu ROLLBACK cũng lỗi thì kết nối bị hủy thay vì trả về với giao dịch dở.
export async function withTransaction<T>(pool: Pool, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  client.on('error', ignoreClientError);
  const tx = { query: (text: string, values?: unknown[]) => client.query(text, values) } as unknown as Tx;
  let discard = false;
  try {
    await client.query('BEGIN');
    try {
      const value = await fn(tx);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
      throw error;
    }
  } finally {
    client.off('error', ignoreClientError);
    client.release(discard ? true : undefined);
  }
}

// DSN-1/RZ-12: pg_advisory_xact_lock(hashtext(key)), chờ tới khi có khóa, nhả khi giao dịch kết thúc.
export async function advisoryXactLock(tx: Tx, key: string): Promise<void> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
}

// DSN-1/RZ-25 bước 3, RZ-29: `SELECT ... FOR UPDATE` (chờ) hoặc `FOR UPDATE NOWAIT` (bận thì LockBusyError).
export async function selectForUpdate<R extends QueryResultRow = QueryResultRow>(
  tx: Tx,
  sql: string,
  values: unknown[] = [],
  { nowait = false }: { nowait?: boolean } = {},
): Promise<QueryResult<R>> {
  if (/\bFOR\s+(UPDATE|SHARE)\b/i.test(sql)) {
    throw new Error('selectForUpdate tự thêm FOR UPDATE, câu truy vấn không được có sẵn FOR UPDATE hay FOR SHARE');
  }
  const statement = `${sql.trim().replace(/;+$/, '')} FOR UPDATE${nowait ? ' NOWAIT' : ''}`;
  try {
    return await tx.query<R>(statement, values);
  } catch (error) {
    if (nowait && hasCode(error, LOCK_NOT_AVAILABLE)) throw new LockBusyError();
    throw error;
  }
}

export type SessionLockResult<T> = { acquired: true; value: T } | { acquired: false };

// DSN-1/RZ-25 bước 1: pg_try_advisory_lock(hashtext(key)), khóa phiên của một kết nối giữ riêng suốt fn, nhả ở finally.
// Không chờ: không lấy được thì trả { acquired: false } mà không chạy fn.
// Khóa phiên sống theo kết nối chứ không theo giao dịch, nên nếu không chắc đã nhả (UNLOCK lỗi hay trả false)
// thì kết nối bị hủy: PostgreSQL nhả khóa khi kết nối đóng, và khóa không bao giờ rò sang người dùng kế tiếp của pool.
export async function withSessionAdvisoryLock<T>(
  pool: Pool,
  key: string,
  fn: () => Promise<T>,
): Promise<SessionLockResult<T>> {
  const client: PoolClient = await pool.connect();
  client.on('error', ignoreClientError);
  let discard = false;
  try {
    let got: boolean;
    try {
      got = (await client.query<{ got: boolean }>('SELECT pg_try_advisory_lock(hashtext($1)) AS got', [key])).rows[0]
        ?.got === true;
    } catch (error) {
      discard = true;
      throw error;
    }
    if (!got) return { acquired: false };

    try {
      return { acquired: true, value: await fn() };
    } finally {
      try {
        const unlocked = await client.query<{ ok: boolean }>('SELECT pg_advisory_unlock(hashtext($1)) AS ok', [key]);
        if (unlocked.rows[0]?.ok !== true) discard = true;
      } catch {
        discard = true;
      }
    }
  } finally {
    client.off('error', ignoreClientError);
    client.release(discard ? true : undefined);
  }
}
