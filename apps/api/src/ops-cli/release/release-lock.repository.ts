// Khóa phát hành bền trên PostgreSQL (DSN-1/DM-45 bảng `release_lock`, DSN-1/RZ-78, DSN-1/API-97).
// Khóa là một dòng bền (không phải khóa tư vấn phiên: khóa phiên chết khi lệnh ops-cli thoát mà `begin` và `end` là hai lệnh
// riêng). Mọi so sánh thời gian dùng `now()` của DB, không dùng giờ máy chạy lệnh. Mọi câu lệnh đều tham số hóa.
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { selectForUpdate, withTransaction, type Tx } from '../../db/transaction';

export const LOCK_KINDS = ['release', 'rollback', 'rerun_live_check'] as const;
export type LockKind = (typeof LOCK_KINDS)[number];

export interface BeginLockInput {
  env: string;
  runId: string;
  kind: LockKind;
  // release.lock_stale_after (giây), đã đọc từ cấu hình; không có mặc định (DSN-1/DM-45).
  staleAfterSeconds: number;
}

// `lock_held`: khóa do run khác giữ còn heartbeat trong release.lock_stale_after (SPEC-4/AC-96).
// `holder_passed_staging`: khóa quá hạn nhưng bản của holder cũ ở passed_staging; RZ-78 chỉ cho tiếp quản khi bản đó ở
// built, còn passed_staging thì Operator chạy `abandon`.
// `unfinished_release`: kind release mà còn bản ở built, passed_staging hoặc live_check_failed (SPEC-4/AC-105).
export type BeginLockRejection = 'lock_held' | 'holder_passed_staging' | 'unfinished_release';

export type BeginLockResult =
  | { acquired: true; takenOver: boolean; failedReleases: number }
  | { acquired: false; reason: BeginLockRejection };

export interface FinishLockResult {
  // true khi dòng khóa khớp (env, holder) và đã bị xóa.
  released: boolean;
  // Số dòng `release` đã đánh failed (built theo SPEC-4/X-02, passed_staging theo SPEC-4/X-09).
  failedReleases: number;
}

export interface ReleaseLockStore {
  begin(input: BeginLockInput): Promise<BeginLockResult>;
  // true khi `runId` đang là holder của khóa `env` và heartbeat_at đã được cập nhật.
  heartbeat(env: string, runId: string): Promise<boolean>;
  // Kiểm của mọi lệnh API-97 có `run_id` mà không nêu env: true khi `runId` đang giữ ít nhất một khóa (heartbeat_at của
  // các khóa đó được cập nhật); false thì run đã mất khóa (hay chưa từng có) và lệnh phải bị từ chối.
  touchHolder(runId: string): Promise<boolean>;
  // Đánh failed mọi dòng built và passed_staging của run (không đụng live_check_failed), không đụng dòng khóa; trả số dòng.
  // Dùng để bù trừ khi một lệnh event ghi xong mà run đã mất khóa (xem `execute` của lệnh release-state).
  failUnfinished(runId: string): Promise<number>;
  // `end` của run: bản của run ở built hoặc passed_staging đánh failed rồi xóa dòng khóa của chính run. Không phải holder
  // thì không đổi gì (`released: false`).
  end(env: string, runId: string): Promise<FinishLockResult>;
  // `abandon` của Operator: như `end` nhưng nêu holder_run_id; bản ở live_check_failed để nguyên.
  abandon(env: string, holderRunId: string): Promise<FinishLockResult>;
}

// Ném trong giao dịch để rollback mọi thứ đã ghi (ví dụ lần tiếp quản) rồi trả lý do từ chối.
class BeginRejected extends Error {
  constructor(readonly reason: BeginLockRejection) {
    super('release_lock: begin bị từ chối');
    this.name = 'BeginRejected';
  }
}

const ERROR_CODE = /^[A-Za-z0-9_]{1,32}$/;

// SPEC-4/X-02 (built, staging lỗi) và SPEC-4/X-09 (passed_staging, deploy lỗi): bản dở của run thành failed.
// Hàm này (và do đó `end`, `abandon`, tiếp quản của `begin`, `failUnfinished`) UPDATE state = 'failed' TRỰC TIẾP, ngoài
// ReleaseStateMachine: trạng thái nguồn bị giới hạn bằng SQL ở tham số `states` (chỉ built và passed_staging). Nếu lưới
// SPEC-4 mục 4 đổi (ví dụ thêm trạng thái nguồn cho X-02 hay X-09) thì phải sửa ở đây cùng với máy trạng thái.
// Một run có thể có nhiều dòng `release` (createBuilt không idempotent, GitHub re-run giữ run_id), nên đánh failed MỌI dòng.
// Khóa các dòng theo `ORDER BY id` như `apply` của kho release để không khóa chết nhau.
async function failUnfinishedReleases(tx: Tx, runId: string, states: readonly ('built' | 'passed_staging')[]): Promise<number> {
  const locked = await selectForUpdate<{ id: string }>(
    tx,
    'SELECT id FROM release WHERE run_id = $1 AND state = ANY($2::release_state[]) ORDER BY id',
    [runId, states],
  );
  if (locked.rows.length === 0) return 0;
  const updated = await tx.query(
    "UPDATE release SET state = 'failed' WHERE id = ANY($1::uuid[]) AND state = ANY($2::release_state[])",
    [locked.rows.map((row) => row.id), states],
  );
  return updated.rowCount ?? 0;
}

export class PostgresReleaseLockRepository implements ReleaseLockStore {
  constructor(
    private readonly pool: Pool,
    private readonly logger: Logger,
  ) {}

  // `begin` KHÔNG idempotent theo run_id (SPEC-4/R-02, DSN-1/RZ-78 đọc theo chữ): chính run đang giữ khóa còn hạn gọi lại
  // `begin` cũng bị từ chối `lock_held`; chỉ khóa quá hạn mới bị tiếp quản. Một GitHub re-run dùng lại run_id vì vậy phải chờ
  // khóa quá hạn hoặc `end` trước. DSN-1/API-97 ghi "run khác" nên cần owner xác nhận nếu muốn idempotent.
  async begin({ env, runId, kind, staleAfterSeconds }: BeginLockInput): Promise<BeginLockResult> {
    return this.guard('begin', async () => {
      try {
        return await withTransaction(this.pool, async (tx) => {
          // Holder cũ (nếu có), khóa dòng cho tới hết giao dịch để biết ai bị tiếp quản.
          const previous = await selectForUpdate<{ holder_run_id: string }>(
            tx,
            'SELECT holder_run_id FROM release_lock WHERE env = $1',
            [env],
          );
          // SPEC-4/R-02, DSN-1/RZ-78: một câu lệnh quyết định ai được khóa. Dòng chưa có thì INSERT (PRIMARY KEY env làm hai
          // begin đồng thời chỉ một bên thắng; bên chậm chờ bên kia commit rồi rơi vào nhánh ON CONFLICT); dòng đã có thì chỉ
          // tiếp quản khi heartbeat_at quá hạn theo giờ DB. Không có dòng nào trả về nghĩa là khóa do run khác giữ còn hạn.
          const taken = await tx.query(
            `INSERT INTO release_lock (env, holder_run_id, kind)
             VALUES ($1, $2, $3)
             ON CONFLICT (env) DO UPDATE
                SET holder_run_id = EXCLUDED.holder_run_id,
                    kind = EXCLUDED.kind,
                    acquired_at = now(),
                    heartbeat_at = now()
              WHERE release_lock.heartbeat_at < now() - make_interval(secs => $4::double precision)
             RETURNING env`,
            [env, runId, kind, staleAfterSeconds],
          );
          if (taken.rows.length === 0) throw new BeginRejected('lock_held');

          let failedReleases = 0;
          const previousHolder = previous.rows[0]?.holder_run_id;
          const takenOver = previousHolder !== undefined;
          if (previousHolder !== undefined) {
            // Từ chối ở MỌI kind (cần owner xác nhận): `abandon` đòi holder_run_id khớp dòng khóa HIỆN CÓ, nên nếu kind
            // rollback hay rerun_live_check tiếp quản được thì bản passed_staging của holder cũ thành mồ côi, không còn đường
            // gỡ và chặn mọi `begin` kind release về sau (SPEC-4/AC-105). RZ-78 chỉ cho tiếp quản khi bản đó ở built.
            const waiting = await tx.query(
              "SELECT 1 FROM release WHERE run_id = $1 AND state = 'passed_staging' LIMIT 1",
              [previousHolder],
            );
            if (waiting.rows.length > 0) throw new BeginRejected('holder_passed_staging');
            // Bản built của holder cũ: staging chưa đạt, chưa gì lên production nên đánh failed (SPEC-4/X-02).
            failedReleases = await failUnfinishedReleases(tx, previousHolder, ['built']);
          }

          // SPEC-4/AC-105: chỉ kind release bị chặn bởi bản chưa kết thúc; rollback và rerun_live_check là đường gỡ lỗi.
          if (kind === 'release') {
            const unfinished = await tx.query(
              "SELECT 1 FROM release WHERE state IN ('built', 'passed_staging', 'live_check_failed') LIMIT 1",
            );
            if (unfinished.rows.length > 0) throw new BeginRejected('unfinished_release');
          }
          return { acquired: true as const, takenOver, failedReleases };
        });
      } catch (error) {
        if (error instanceof BeginRejected) return { acquired: false as const, reason: error.reason };
        throw error;
      }
    });
  }

  async heartbeat(env: string, runId: string): Promise<boolean> {
    return this.guard('heartbeat', async () => {
      const result = await this.pool.query(
        'UPDATE release_lock SET heartbeat_at = now() WHERE env = $1 AND holder_run_id = $2',
        [env, runId],
      );
      return result.rowCount === 1;
    });
  }

  async touchHolder(runId: string): Promise<boolean> {
    return this.guard('touchHolder', async () => {
      const result = await this.pool.query('UPDATE release_lock SET heartbeat_at = now() WHERE holder_run_id = $1', [runId]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  async failUnfinished(runId: string): Promise<number> {
    return this.guard('failUnfinished', () =>
      withTransaction(this.pool, (tx) => failUnfinishedReleases(tx, runId, ['built', 'passed_staging'])),
    );
  }

  end(env: string, runId: string): Promise<FinishLockResult> {
    return this.finish('end', env, runId);
  }

  // KHÔNG ghi audit dù DSN-1/API-97 ghi "ghi audit theo RZ-44": DM-47 chưa có loại sự kiện cho `abandon` (mâu thuẫn giữa
  // API-97 và DM-47, chờ owner) và chưa rõ actor của lệnh chạy trên máy Operator. KHÔNG kiểm MFA ở đây: MFA của phiên
  // Identity Center là chính sách IAM (như API-96), lệnh chỉ cần kết nối được DB.
  abandon(env: string, holderRunId: string): Promise<FinishLockResult> {
    return this.finish('abandon', env, holderRunId);
  }

  // Cùng thân cho `end` và `abandon`: khóa dòng khóa, kiểm holder, đánh failed bản dở của holder, xóa dòng khóa; một giao dịch.
  // Không phải holder thì không ghi gì: run bị từ chối ở `begin`, hay đã mất khóa, không nhả được khóa của run khác.
  private finish(operation: string, env: string, holderRunId: string): Promise<FinishLockResult> {
    return this.guard(operation, () =>
      withTransaction(this.pool, async (tx) => {
        const held = await selectForUpdate(
          tx,
          'SELECT 1 FROM release_lock WHERE env = $1 AND holder_run_id = $2',
          [env, holderRunId],
        );
        if (held.rows.length === 0) return { released: false, failedReleases: 0 };
        const failedReleases = await failUnfinishedReleases(tx, holderRunId, ['built', 'passed_staging']);
        await tx.query('DELETE FROM release_lock WHERE env = $1 AND holder_run_id = $2', [env, holderRunId]);
        return { released: true, failedReleases };
      }),
    );
  }

  // Ghi log nguyên nhân (chỉ tên lỗi và mã) trước khi ném lại: lệnh chỉ in câu cố định. Thông điệp lỗi của pg có thể mang
  // chuỗi kết nối hay giá trị (run_id) nên không vào log.
  private async guard<T>(operation: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
      this.logger.error(
        {
          operation,
          errName: error instanceof Error ? error.name : typeof error,
          ...(typeof code === 'string' && ERROR_CODE.test(code) ? { errCode: code } : {}),
        },
        'Kho khóa phát hành lỗi',
      );
      throw error;
    }
  }
}
