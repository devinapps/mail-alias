import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { logConnectionError } from './pool';
import { maskSql } from './sql-scan';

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
const LOCKING_CLAUSE = /\bFOR\s+(?:UPDATE|SHARE|NO\s+KEY\s+UPDATE|KEY\s+SHARE)\b/i;

// Pool chỉ nghe lỗi của kết nối rảnh. Kết nối đang cho mượn mà bị cắt khi không có câu lệnh nào chạy (ví dụ trong lúc
// fn làm việc khác) sẽ phát 'error' không ai nghe và làm sập tiến trình; lỗi được ghi log (tên và thông điệp) và vẫn hiện
// ở câu lệnh kế tiếp.
function listenToClientErrors(pool: Pool, client: PoolClient): () => void {
  const onError = (error: Error): void => logConnectionError(pool, error);
  client.on('error', onError);
  return () => void client.off('error', onError);
}

const TX_CLOSED_MESSAGE = 'Giao dịch đã kết thúc: không được dùng tx ngoài hàm của withTransaction';

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}

// BEGIN, chạy fn, COMMIT; fn ném lỗi (hay COMMIT lỗi) thì ROLLBACK rồi ném lại đúng lỗi đó.
// Kết nối luôn được trả về pool, nhưng bị HỦY thay vì trả về khi không chắc trạng thái của nó: BEGIN lỗi, COMMIT lỗi
// (không biết đã commit hay chưa) hoặc ROLLBACK lỗi (giao dịch có thể còn dở).
// Tx chỉ dùng được trong fn: gọi tx.query sau khi withTransaction trả về (tx đã lưu lại, truy vấn bắn rồi quên) ném lỗi,
// vì lúc đó kết nối đã thuộc về người dùng khác của pool.
export async function withTransaction<T>(pool: Pool, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  const stopListening = listenToClientErrors(pool, client);
  let closed = false;
  const tx = {
    query: async (text: string, values?: unknown[]) => {
      if (closed) throw new Error(TX_CLOSED_MESSAGE);
      return client.query(text, values);
    },
  } as unknown as Tx;
  let discard = false;
  try {
    try {
      await client.query('BEGIN');
    } catch (error) {
      discard = true;
      throw error;
    }
    try {
      const value = await fn(tx);
      closed = true;
      try {
        await client.query('COMMIT');
      } catch (error) {
        discard = true;
        throw error;
      }
      return value;
    } catch (error) {
      closed = true;
      if (!discard) {
        try {
          await client.query('ROLLBACK');
        } catch {
          discard = true;
        }
      }
      throw error;
    }
  } finally {
    closed = true;
    stopListening();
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
  // Chú thích, chuỗi và tên trong "..." không tính: chỉ khóa dòng thật trong mã mới bị từ chối.
  if (LOCKING_CLAUSE.test(maskSql(sql))) {
    throw new Error(
      'selectForUpdate tự thêm FOR UPDATE, câu truy vấn không được có sẵn FOR UPDATE, FOR NO KEY UPDATE, FOR SHARE hay FOR KEY SHARE',
    );
  }
  // Xuống dòng trước FOR UPDATE để chú thích -- ở cuối câu không nuốt mất nó (khi đó dòng không bị khóa mà không ai biết).
  const statement = `${sql.trim().replace(/;+$/, '')}\nFOR UPDATE${nowait ? ' NOWAIT' : ''}`;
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
  const stopListening = listenToClientErrors(pool, client);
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
    stopListening();
    client.release(discard ? true : undefined);
  }
}
