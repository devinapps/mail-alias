// Kho bản ghi `release` trên PostgreSQL (DSN-1/DM-36, DSN-1/DM-45) cho máy trạng thái bản phát hành.
// Mọi câu lệnh đều tham số hóa; giá trị từ ngoài (digest, run_id, version_id) không bao giờ được nối vào SQL.
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { selectForUpdate, withTransaction } from '../../db/transaction';
import type {
  ReleaseChange,
  ReleaseRecord,
  ReleaseRepository,
  ReleaseState,
} from './release-state.machine';

// Giá trị của event `built` (SPEC-4/DF-10, DSN-1/RZ-78): tạo dòng `release` ở trạng thái built.
export interface BuiltReleaseInput {
  versionId: string;
  digest: string;
  runId: string;
}

// version_id và digest của một bản (DSN-1/DM-36): thứ rollback cần để triển khai lại bản trước. Không nằm trong
// `ReleaseRecord` của máy vì máy không cần chúng.
export interface ReleaseVersion {
  versionId: string;
  digest: string;
}

// ReleaseRepository của máy cộng phần mà máy không có: tạo bản ghi và đọc version_id, digest.
export interface ReleaseStore extends ReleaseRepository {
  // null khi không có bản.
  findDigest(id: string): Promise<ReleaseVersion | null>;
  // Trả id của dòng mới.
  createBuilt(input: BuiltReleaseInput): Promise<string>;
}

// Dữ liệu bất nhất (ví dụ hai bản cùng live): fail-closed, không chọn bừa một bản.
class ReleaseDataError extends Error {
  constructor() {
    super('release: dữ liệu bản phát hành bất nhất');
    this.name = 'ReleaseDataError';
  }
}

// Một dòng không còn ở trạng thái `from` khi đã khóa: ném để giao dịch rollback mọi dòng đã ghi trước đó.
class StaleReleaseError extends Error {}

interface ReleaseRow {
  id: string;
  state: ReleaseState;
  previous_release_id: string | null;
  rolled_back_once: boolean;
}

const COLUMNS = 'id, state, previous_release_id, rolled_back_once';
const ERROR_CODE = /^[A-Za-z0-9_]{1,32}$/;

function toRecord(row: ReleaseRow): ReleaseRecord {
  return {
    id: row.id,
    state: row.state,
    previousReleaseId: row.previous_release_id,
    rolledBackOnce: row.rolled_back_once,
  };
}

export class PostgresReleaseRepository implements ReleaseStore {
  constructor(
    private readonly pool: Pool,
    private readonly logger: Logger,
  ) {}

  async find(id: string): Promise<ReleaseRecord | null> {
    return this.guard('find', async () => {
      const result = await this.pool.query<ReleaseRow>(`SELECT ${COLUMNS} FROM release WHERE id = $1`, [id]);
      return result.rows[0] ? toRecord(result.rows[0]) : null;
    });
  }

  async findDigest(id: string): Promise<ReleaseVersion | null> {
    return this.guard('findDigest', async () => {
      const result = await this.pool.query<{ version_id: string; digest: string }>(
        'SELECT version_id, digest FROM release WHERE id = $1',
        [id],
      );
      const found = result.rows[0];
      return found ? { versionId: found.version_id, digest: found.digest } : null;
    });
  }

  findLive(): Promise<ReleaseRecord | null> {
    return this.findByState('findLive', 'live');
  }

  findLiveCheckFailed(): Promise<ReleaseRecord | null> {
    return this.findByState('findLiveCheckFailed', 'live_check_failed');
  }

  async createBuilt({ versionId, digest, runId }: BuiltReleaseInput): Promise<string> {
    return this.guard('createBuilt', async () => {
      // previous_release_id NULL và rolled_back_once false là mặc định của cột; created_at là `now()` của DB.
      const result = await this.pool.query<{ id: string }>(
        "INSERT INTO release (version_id, digest, state, run_id) VALUES ($1, $2, 'built', $3) RETURNING id",
        [versionId, digest, runId],
      );
      const created = result.rows[0];
      if (!created) throw new ReleaseDataError();
      return created.id;
    });
  }

  // So-sánh-rồi-ghi trong MỘT giao dịch: khóa các dòng sắp đổi (`SELECT ... FOR UPDATE ... ORDER BY id`: mọi lần ghi khóa
  // theo cùng một thứ tự nên hai lần ghi đổi cùng các bản theo thứ tự ngược nhau không khóa chết nhau), kiểm mọi dòng còn
  // ở `from`, rồi mới ghi. Trả đúng `true` khi áp xong.
  // Lớp chính chặn hai lần phát hành chạy chen nhau là khóa phát hành bền (TK-34, DSN-1/RZ-78). Phần này là lớp dự phòng:
  // `AND state = from` ở UPDATE cùng `StaleReleaseError` làm một lần ghi lọt qua khóa phát hành vẫn không ghi đè.
  async apply(changes: readonly ReleaseChange[]): Promise<boolean> {
    return this.guard('apply', async () => {
      const ids = changes.map((change) => change.id);
      if (new Set(ids).size !== ids.length) throw new ReleaseDataError();
      try {
        return await withTransaction(this.pool, async (tx) => {
          const locked = await selectForUpdate<{ id: string; state: ReleaseState }>(
            tx,
            'SELECT id, state FROM release WHERE id = ANY($1::uuid[]) ORDER BY id',
            [ids],
          );
          const current = new Map(locked.rows.map((row) => [row.id, row.state]));
          // SPEC-4 mục 4: dòng đã bị đổi (hay không còn) bởi lần ghi khác thì không ghi đè.
          if (changes.some((change) => current.get(change.id) !== change.from)) return false;
          for (const change of changes) {
            const updated = await tx.query(
              `UPDATE release
                  SET state = $2::release_state,
                      previous_release_id = CASE WHEN $3::boolean THEN $4::uuid ELSE previous_release_id END,
                      rolled_back_once = CASE WHEN $5::boolean THEN $6::boolean ELSE rolled_back_once END
                WHERE id = $1 AND state = $7::release_state`,
              [
                change.id,
                change.to,
                change.previousReleaseId !== undefined,
                change.previousReleaseId ?? null,
                change.rolledBackOnce !== undefined,
                change.rolledBackOnce ?? false,
                change.from,
              ],
            );
            if (updated.rowCount !== 1) throw new StaleReleaseError();
          }
          return true;
        });
      } catch (error) {
        if (error instanceof StaleReleaseError) return false;
        throw error;
      }
    });
  }

  private findByState(operation: string, state: ReleaseState): Promise<ReleaseRecord | null> {
    return this.guard(operation, async () => {
      const result = await this.pool.query<ReleaseRow>(
        // LIMIT 2 chỉ để phân biệt "một" với "nhiều": nhiều dòng là lỗi dữ liệu (ném), nên thứ tự không có nghĩa.
        `SELECT ${COLUMNS} FROM release WHERE state = $1::release_state LIMIT 2`,
        [state],
      );
      if (result.rows.length > 1) throw new ReleaseDataError();
      return result.rows[0] ? toRecord(result.rows[0]) : null;
    });
  }

  // Máy trạng thái cố ý bỏ nguyên nhân gốc khi kho lỗi, nên kho ghi log ở đây trước khi ném lại. Chỉ tên lỗi và mã
  // (SQLSTATE hay mã hệ thống như ECONNREFUSED): thông điệp lỗi của pg có thể mang chuỗi kết nối, địa chỉ máy hay giá trị
  // (digest, run_id) nên không vào log.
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
        'Kho bản ghi release lỗi',
      );
      throw error;
    }
  }
}
