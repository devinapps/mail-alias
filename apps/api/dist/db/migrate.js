"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FORBIDDEN_MESSAGES = exports.MigrationError = exports.MIGRATIONS_DIR = void 0;
exports.runMigrations = runMigrations;
exports.findForbiddenViolations = findForbiddenViolations;
exports.findForbiddenStatements = findForbiddenStatements;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const sql_scan_1 = require("./sql-scan");
const transaction_1 = require("./transaction");
// Tệp .sql đánh số của CMP-15; nest-cli.json chép thư mục này sang dist khi build.
exports.MIGRATIONS_DIR = (0, node_path_1.join)(__dirname, 'migrations');
const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;
const LOCK_KEY = 'schema_migration';
class MigrationError extends Error {
    code;
    position;
    constructor(message, { cause, code, position } = {}) {
        super(message, cause === undefined ? undefined : { cause });
        this.name = 'MigrationError';
        if (code !== undefined)
            this.code = code;
        if (position !== undefined)
            this.position = position;
    }
}
exports.MigrationError = MigrationError;
function stringField(error, field) {
    const value = typeof error === 'object' && error !== null ? error[field] : undefined;
    return typeof value === 'string' ? value : undefined;
}
async function readMigrationFiles(dir) {
    const entries = (await (0, promises_1.readdir)(dir)).filter((entry) => entry.endsWith('.sql')).sort();
    const files = [];
    const byVersion = new Map();
    for (const entry of entries) {
        const match = FILE_PATTERN.exec(entry);
        if (!match)
            throw new MigrationError(`Tên tệp migration phải có dạng NNNN_ten.sql (chữ thường, số, gạch dưới): ${entry}`);
        const [, version = '', name = ''] = match;
        const earlier = byVersion.get(version);
        if (earlier)
            throw new MigrationError(`Trùng số migration ${version}: ${earlier}, ${entry}`);
        byVersion.set(version, entry);
        // CRLF và LF cho cùng một checksum: checkout trên Windows hay autocrlf không được tính là sửa tệp đã áp dụng.
        const sql = (await (0, promises_1.readFile)((0, node_path_1.join)(dir, entry), 'utf8')).replace(/\r\n/g, '\n');
        files.push({
            version,
            name,
            id: entry.slice(0, -'.sql'.length),
            sql,
            checksum: (0, node_crypto_1.createHash)('sha256').update(sql).digest('hex'),
        });
    }
    return files;
}
async function ensureHistoryTable(tx) {
    await tx.query(`CREATE TABLE IF NOT EXISTS schema_migration (
      version text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
}
// Lịch sử đã áp dụng phải khớp thư mục: mọi phiên bản đã áp dụng vẫn còn tệp, và tệp chưa áp dụng không được có số thấp hơn
// số cao nhất đã áp dụng (số có khoảng trống như 0001, 0003 thì được; tệp mới phải đánh số lớn hơn).
function verifyHistory(applied, files) {
    const fileVersions = new Set(files.map((file) => file.version));
    for (const row of applied) {
        if (!fileVersions.has(row.version)) {
            throw new MigrationError(`Migration ${row.version}_${row.name} đã áp dụng nhưng tệp không còn trong thư mục`);
        }
    }
    const appliedVersions = new Set(applied.map((row) => row.version));
    const highest = applied.reduce((max, row) => (row.version > max ? row.version : max), '');
    for (const file of files) {
        if (!appliedVersions.has(file.version) && file.version < highest) {
            throw new MigrationError(`Migration ${file.id} có số ${file.version} thấp hơn số đã áp dụng cao nhất ${highest}: sai thứ tự, hãy đánh số lại lớn hơn ${highest}`);
        }
    }
}
async function readHistory(tx) {
    return (await tx.query('SELECT version, name, checksum FROM schema_migration ORDER BY version')).rows;
}
// Kiểm lịch sử trước khi chạy tệp nào, dưới khóa tư vấn để không đọc giữa chừng một bộ chạy khác.
async function checkHistory(pool, files) {
    await (0, transaction_1.withTransaction)(pool, async (tx) => {
        await (0, transaction_1.advisoryXactLock)(tx, LOCK_KEY);
        await ensureHistoryTable(tx);
        verifyHistory(await readHistory(tx), files);
    });
}
// Mỗi tệp chạy trong một giao dịch cùng với dòng schema_migration của nó; khóa tư vấn theo giao dịch
// tuần tự hóa các bộ chạy song song (hai tiến trình khởi động cùng lúc) nên mỗi tệp chạy đúng một lần.
async function applyOne(pool, file, files) {
    return (0, transaction_1.withTransaction)(pool, async (tx) => {
        await (0, transaction_1.advisoryXactLock)(tx, LOCK_KEY);
        await ensureHistoryTable(tx);
        const applied = await readHistory(tx);
        // Kiểm lại dưới khóa: bộ chạy khác có thể vừa áp dụng một số cao hơn kể từ lần kiểm đầu.
        verifyHistory(applied, files);
        const existing = applied.find((row) => row.version === file.version);
        if (existing) {
            if (existing.checksum !== file.checksum) {
                throw new MigrationError(`Migration ${file.id} đã áp dụng nhưng nội dung đã bị sửa`);
            }
            return false;
        }
        try {
            await tx.query(file.sql);
        }
        catch (error) {
            throw new MigrationError(`Migration ${file.id} thất bại: ${error instanceof Error ? error.message : String(error)}`, {
                cause: error,
                code: stringField(error, 'code'),
                position: stringField(error, 'position'),
            });
        }
        await tx.query('INSERT INTO schema_migration (version, name, checksum) VALUES ($1, $2, $3)', [
            file.version,
            file.name,
            file.checksum,
        ]);
        return true;
    });
}
// Trả tên các tệp vừa áp dụng, theo thứ tự số; chạy lại khi không có tệp mới thì trả [] và không đổi gì.
async function runMigrations(pool, { dir = exports.MIGRATIONS_DIR } = {}) {
    const files = await readMigrationFiles(dir);
    await checkHistory(pool, files);
    const done = [];
    for (const file of files) {
        if (await applyOne(pool, file, files))
            done.push(file.id);
    }
    return done;
}
exports.FORBIDDEN_MESSAGES = {
    DROP: 'DROP bị cấm ở mọi nơi ngoài chú thích, kể cả trong chuỗi và thân $$...$$ (DSN-1/RZ-79)',
    EXECUTE: 'EXECUTE SQL động bị cấm (DSN-1/RZ-79); chỉ CREATE TRIGGER ... EXECUTE FUNCTION|PROCEDURE ten() được phép',
    DO: 'Khối DO bị cấm (DSN-1/RZ-79)',
    STRING_MODE: 'Không được nhắc tới standard_conforming_strings hay set_config: đổi cách đọc chuỗi \\ làm bộ dò mù (DSN-1/RZ-79)',
    COMMENT: 'Chú thích khối /* không đóng: phần còn lại của tệp bị giấu khỏi bộ dò (DSN-1/RZ-79)',
};
const EXECUTE_WORD = /\bEXECUTE\b/gi;
const TRIGGER_EXECUTE = /\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\s+[\w$.]+\s*\(/gi;
function splitStatements(tokens) {
    const statements = [[]];
    for (const token of tokens) {
        if (token.kind !== 'code' || !token.text.includes(';')) {
            statements[statements.length - 1]?.push(token);
            continue;
        }
        token.text.split(';').forEach((piece, index) => {
            if (index > 0)
                statements.push([]);
            statements[statements.length - 1]?.push({ kind: 'code', text: piece });
        });
    }
    return statements;
}
// DSN-1/RZ-79: migration chỉ theo kiểu expand-contract để bản trước đọc được dữ liệu. Chính sách BẢO THỦ: một migration
// không được chứa từ DROP ngoài chú thích, vì một bộ dò "thông minh" bỏ qua chuỗi sẽ để lọt SQL động.
//
// Bộ dò tách từ vựng đúng như PostgreSQL (chú thích -- và /* */ lồng nhau, '...' kể cả E'...' với \ thoát và '' đôi,
// "..." , $tag$...$tag$) rồi báo, theo từng câu lệnh (tách theo ; ngoài chuỗi và chú thích):
//  - DROP: từ DROP nguyên từ, không phân biệt hoa thường, Ở BẤT CỨ ĐÂU ngoài chú thích, kể cả trong chuỗi, tên "..."
//    và thân dollar-quoted (nên khối DO chứa EXECUTE một chuỗi DROP bị bắt dù chuỗi che giấu); drop_log, dropped không phải.
//  - EXECUTE: nguyên từ ở bất cứ đâu ngoài chú thích (SQL động có thể ghép chuỗi che DROP), trừ cú pháp trigger tĩnh
//    cụm EXECUTE FUNCTION (hoặc PROCEDURE) rồi tên hàm và dấu mở ngoặc, nằm ở mã chứ không trong chuỗi hay thân dollar-quoted.
//  - DO: câu lệnh bắt đầu bằng từ DO (khối mã ẩn); mệnh đề ON CONFLICT DO của INSERT không phải vì DO không đứng đầu câu lệnh.
//  - STRING_MODE: nhắc tới standard_conforming_strings hay set_config, vì tắt chế độ này đổi cách PostgreSQL đọc \ trong
//    chuỗi thường và làm bộ dò lệch với máy chủ.
//  - COMMENT: chú thích khối không đóng (PostgreSQL báo lỗi nhưng bộ dò không được coi phần sau là vô hại).
// Lệch giữa bộ dò và PostgreSQL chỉ được phép theo hướng đọc nhiều hơn (xem sql-scan.ts), nên không có đường lách bằng
// cách đẩy mã vào vùng bộ dò coi là chú thích.
function findForbiddenViolations(sql) {
    const violations = [];
    for (const tokens of splitStatements((0, sql_scan_1.tokenizeSql)(sql))) {
        const raw = tokens.map((token) => (token.kind === 'comment' ? ' ' : token.text)).join('');
        const masked = (0, sql_scan_1.maskTokens)(tokens);
        const statement = raw.trim();
        const unterminated = tokens.find((token) => token.kind === 'comment' && token.unterminated);
        const rules = [];
        if (/\bDROP\b/i.test(raw))
            rules.push('DROP');
        if ((raw.match(EXECUTE_WORD)?.length ?? 0) > (masked.match(TRIGGER_EXECUTE)?.length ?? 0))
            rules.push('EXECUTE');
        if (/^\s*DO\b/i.test(masked))
            rules.push('DO');
        if (/\b(?:standard_conforming_strings|set_config)\b/i.test(raw))
            rules.push('STRING_MODE');
        if (unterminated)
            rules.push('COMMENT');
        for (const rule of rules) {
            violations.push({ rule, message: exports.FORBIDDEN_MESSAGES[rule], statement: statement || (unterminated?.text.trim() ?? '') });
        }
    }
    return violations;
}
// Các câu lệnh vi phạm (mỗi câu một lần), cho nơi chỉ cần danh sách; lý do nằm ở findForbiddenViolations.
function findForbiddenStatements(sql) {
    return [...new Set(findForbiddenViolations(sql).map((violation) => violation.statement))];
}
