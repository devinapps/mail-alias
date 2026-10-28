import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { advisoryXactLock, withTransaction } from './transaction';

// Tệp .sql đánh số của CMP-15; nest-cli.json chép thư mục này sang dist khi build.
export const MIGRATIONS_DIR = join(__dirname, 'migrations');

const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;
const LOCK_KEY = 'schema_migration';

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

interface MigrationFile {
  version: string;
  name: string;
  id: string;
  sql: string;
  checksum: string;
}

async function readMigrationFiles(dir: string): Promise<MigrationFile[]> {
  const entries = (await readdir(dir)).filter((entry) => entry.endsWith('.sql')).sort();
  const files: MigrationFile[] = [];
  const byVersion = new Map<string, string>();
  for (const entry of entries) {
    const match = FILE_PATTERN.exec(entry);
    if (!match) throw new MigrationError(`Tên tệp migration phải có dạng NNNN_ten.sql (chữ thường, số, gạch dưới): ${entry}`);
    const [, version = '', name = ''] = match;
    const earlier = byVersion.get(version);
    if (earlier) throw new MigrationError(`Trùng số migration ${version}: ${earlier}, ${entry}`);
    byVersion.set(version, entry);
    const sql = await readFile(join(dir, entry), 'utf8');
    files.push({
      version,
      name,
      id: entry.slice(0, -'.sql'.length),
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }
  return files;
}

// Mỗi tệp chạy trong một giao dịch cùng với dòng schema_migration của nó; khóa tư vấn theo giao dịch
// tuần tự hóa các bộ chạy song song (hai tiến trình khởi động cùng lúc) nên mỗi tệp chạy đúng một lần.
async function applyOne(pool: Pool, file: MigrationFile): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    await advisoryXactLock(tx, LOCK_KEY);
    await tx.query(`CREATE TABLE IF NOT EXISTS schema_migration (
      version text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const existing = await tx.query<{ checksum: string }>('SELECT checksum FROM schema_migration WHERE version = $1', [
      file.version,
    ]);
    if (existing.rows[0]) {
      if (existing.rows[0].checksum !== file.checksum) {
        throw new MigrationError(`Migration ${file.id} đã áp dụng nhưng nội dung đã bị sửa`);
      }
      return false;
    }
    try {
      await tx.query(file.sql);
    } catch (error) {
      throw new MigrationError(`Migration ${file.id} thất bại: ${error instanceof Error ? error.message : String(error)}`);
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
export async function runMigrations(pool: Pool, { dir = MIGRATIONS_DIR }: { dir?: string } = {}): Promise<string[]> {
  const files = await readMigrationFiles(dir);
  const done: string[] = [];
  for (const file of files) {
    if (await applyOne(pool, file)) done.push(file.id);
  }
  return done;
}

// DSN-1/RZ-79: migration chỉ theo kiểu expand-contract để bản trước đọc được dữ liệu, nên không có lệnh DROP.
// Bỏ chú thích và chuỗi ký tự trước khi dò; trả từng câu lệnh (tách theo dấu ;) có chứa từ DROP.
export function findForbiddenStatements(sql: string): string[] {
  const code = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, (match) => (match.startsWith("'") ? "''" : ' '));
  return code
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => /\bDROP\b/i.test(statement));
}
