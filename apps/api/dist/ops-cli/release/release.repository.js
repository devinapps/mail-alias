"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostgresReleaseRepository = void 0;
const transaction_1 = require("../../db/transaction");
// Dữ liệu bất nhất (ví dụ hai bản cùng live): fail-closed, không chọn bừa một bản.
class ReleaseDataError extends Error {
    constructor() {
        super('release: dữ liệu bản phát hành bất nhất');
        this.name = 'ReleaseDataError';
    }
}
// Một dòng không còn ở trạng thái `from` khi đã khóa: ném để giao dịch rollback mọi dòng đã ghi trước đó.
class StaleReleaseError extends Error {
}
const COLUMNS = 'id, state, previous_release_id, rolled_back_once';
const ERROR_CODE = /^[A-Za-z0-9_]{1,32}$/;
function toRecord(row) {
    return {
        id: row.id,
        state: row.state,
        previousReleaseId: row.previous_release_id,
        rolledBackOnce: row.rolled_back_once,
    };
}
class PostgresReleaseRepository {
    pool;
    logger;
    constructor(pool, logger) {
        this.pool = pool;
        this.logger = logger;
    }
    async find(id) {
        return this.guard('find', async () => {
            const result = await this.pool.query(`SELECT ${COLUMNS} FROM release WHERE id = $1`, [id]);
            return result.rows[0] ? toRecord(result.rows[0]) : null;
        });
    }
    async findDigest(id) {
        return this.guard('findDigest', async () => {
            const result = await this.pool.query('SELECT version_id, digest FROM release WHERE id = $1', [id]);
            const found = result.rows[0];
            return found ? { versionId: found.version_id, digest: found.digest } : null;
        });
    }
    findLive() {
        return this.findByState('findLive', 'live');
    }
    findLiveCheckFailed() {
        return this.findByState('findLiveCheckFailed', 'live_check_failed');
    }
    async createBuilt({ versionId, digest, runId }) {
        return this.guard('createBuilt', async () => {
            // previous_release_id NULL và rolled_back_once false là mặc định của cột; created_at là `now()` của DB.
            const result = await this.pool.query("INSERT INTO release (version_id, digest, state, run_id) VALUES ($1, $2, 'built', $3) RETURNING id", [versionId, digest, runId]);
            const created = result.rows[0];
            if (!created)
                throw new ReleaseDataError();
            return created.id;
        });
    }
    // So-sánh-rồi-ghi trong MỘT giao dịch: khóa các dòng sắp đổi (`SELECT ... FOR UPDATE ... ORDER BY id`: mọi lần ghi khóa
    // theo cùng một thứ tự nên hai lần ghi đổi cùng các bản theo thứ tự ngược nhau không khóa chết nhau), kiểm mọi dòng còn
    // ở `from`, rồi mới ghi. Trả đúng `true` khi áp xong.
    // Lớp chính chặn hai lần phát hành chạy chen nhau là khóa phát hành bền (TK-34, DSN-1/RZ-78). Phần này là lớp dự phòng:
    // `AND state = from` ở UPDATE cùng `StaleReleaseError` làm một lần ghi lọt qua khóa phát hành vẫn không ghi đè.
    async apply(changes) {
        return this.guard('apply', async () => {
            const ids = changes.map((change) => change.id);
            if (new Set(ids).size !== ids.length)
                throw new ReleaseDataError();
            try {
                return await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
                    const locked = await (0, transaction_1.selectForUpdate)(tx, 'SELECT id, state FROM release WHERE id = ANY($1::uuid[]) ORDER BY id', [ids]);
                    const current = new Map(locked.rows.map((row) => [row.id, row.state]));
                    // SPEC-4 mục 4: dòng đã bị đổi (hay không còn) bởi lần ghi khác thì không ghi đè.
                    if (changes.some((change) => current.get(change.id) !== change.from))
                        return false;
                    for (const change of changes) {
                        const updated = await tx.query(`UPDATE release
                  SET state = $2::release_state,
                      previous_release_id = CASE WHEN $3::boolean THEN $4::uuid ELSE previous_release_id END,
                      rolled_back_once = CASE WHEN $5::boolean THEN $6::boolean ELSE rolled_back_once END
                WHERE id = $1 AND state = $7::release_state`, [
                            change.id,
                            change.to,
                            change.previousReleaseId !== undefined,
                            change.previousReleaseId ?? null,
                            change.rolledBackOnce !== undefined,
                            change.rolledBackOnce ?? false,
                            change.from,
                        ]);
                        if (updated.rowCount !== 1)
                            throw new StaleReleaseError();
                    }
                    return true;
                });
            }
            catch (error) {
                if (error instanceof StaleReleaseError)
                    return false;
                throw error;
            }
        });
    }
    findByState(operation, state) {
        return this.guard(operation, async () => {
            const result = await this.pool.query(
            // LIMIT 2 chỉ để phân biệt "một" với "nhiều": nhiều dòng là lỗi dữ liệu (ném), nên thứ tự không có nghĩa.
            `SELECT ${COLUMNS} FROM release WHERE state = $1::release_state LIMIT 2`, [state]);
            if (result.rows.length > 1)
                throw new ReleaseDataError();
            return result.rows[0] ? toRecord(result.rows[0]) : null;
        });
    }
    // Máy trạng thái cố ý bỏ nguyên nhân gốc khi kho lỗi, nên kho ghi log ở đây trước khi ném lại. Chỉ tên lỗi và mã
    // (SQLSTATE hay mã hệ thống như ECONNREFUSED): thông điệp lỗi của pg có thể mang chuỗi kết nối, địa chỉ máy hay giá trị
    // (digest, run_id) nên không vào log.
    async guard(operation, run) {
        try {
            return await run();
        }
        catch (error) {
            const code = typeof error === 'object' && error !== null ? error.code : undefined;
            this.logger.error({
                operation,
                errName: error instanceof Error ? error.name : typeof error,
                ...(typeof code === 'string' && ERROR_CODE.test(code) ? { errCode: code } : {}),
            }, 'Kho bản ghi release lỗi');
            throw error;
        }
    }
}
exports.PostgresReleaseRepository = PostgresReleaseRepository;
