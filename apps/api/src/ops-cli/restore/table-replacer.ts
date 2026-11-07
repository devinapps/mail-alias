import type { Pool } from 'pg';
import type { StagedFileCleaner } from '../../accounts/account-delete.service';
import type { Tx } from '../../db/transaction';
import { RESTORED_TABLES, type RestoredTable } from './restore-tables';

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

// Dòng của bản sao lưu đọc thành một mảng JSON; jsonb_populate_recordset dựng lại đúng kiểu cột ở DB đang chạy.
async function readBackup(source: Pool, table: string): Promise<string> {
  const { rows } = await source.query<{ data: string }>(`SELECT coalesce(jsonb_agg(t), '[]')::text AS data FROM ${ident(table)} t`);
  return rows[0]!.data;
}

async function columnsOf(tx: Tx, table: string): Promise<string[]> {
  const { rows } = await tx.query<{ column_name: string }>(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position',
    [table],
  );
  return rows.map((row) => row.column_name);
}

const backupRows = (table: string): string => `jsonb_populate_recordset(NULL::${ident(table)}, $1::jsonb)`;

// DSN-1/RZ-83 mục 3: thay nội dung các bảng khôi phục bằng bản sao lưu (`source`, DB đã khôi phục) trong giao dịch `tx` do người gọi mở
// trên DB đang chạy; lỗi giữa chừng thì người gọi rollback và DB đang chạy không đổi.
export async function replaceRestoredTables(source: Pool, tx: Tx, stagedFiles: StagedFileCleaner): Promise<void> {
  const data = new Map<string, string>();
  for (const table of RESTORED_TABLES) data.set(table.name, await readBackup(source, table.name));

  // DSN-1/RZ-83, RZ-29: tài khoản chỉ có sau điểm khôi phục bị xóa như xóa cứng; CMP-12 dọn staged_file của nó trước (khóa ngoại RESTRICT).
  const gone = await tx.query<{ id: string }>(`SELECT id FROM account WHERE id NOT IN (SELECT id FROM ${backupRows('account')})`, [data.get('account')]);
  for (const row of gone.rows) await stagedFiles.removeAllForAlias(row.id, tx);

  // Dòng con không có trong bản sao lưu xóa trước dòng cha (khóa ngoại RESTRICT như message_ownership tới import_run, message_index tới hub).
  for (const table of [...RESTORED_TABLES].reverse()) await deleteMissing(tx, table, data.get(table.name)!);
  // SPEC-4/R-07, DSN-1/RZ-83: account và hub ghi đè theo id, không xóa hết rồi chèn lại (cascade sẽ xóa security_history của tài khoản còn).
  for (const table of RESTORED_TABLES) await upsert(tx, table, data.get(table.name)!);
}

async function deleteMissing(tx: Tx, table: RestoredTable, data: string): Promise<void> {
  if (table.key === null) {
    await tx.query(`DELETE FROM ${ident(table.name)}`);
    return;
  }
  const key = table.key.map(ident).join(', ');
  await tx.query(`DELETE FROM ${ident(table.name)} WHERE (${key}) NOT IN (SELECT ${key} FROM ${backupRows(table.name)})`, [data]);
}

async function upsert(tx: Tx, table: RestoredTable, data: string): Promise<void> {
  const columns = await columnsOf(tx, table.name);
  const list = columns.map(ident).join(', ');
  const insert = `INSERT INTO ${ident(table.name)} (${list}) SELECT ${list} FROM ${backupRows(table.name)}`;
  if (table.key === null) {
    await tx.query(insert, [data]);
    return;
  }
  const key = table.key;
  const rest = columns.filter((column) => !key.includes(column));
  const action = rest.length === 0 ? 'DO NOTHING' : `DO UPDATE SET ${rest.map((column) => `${ident(column)} = EXCLUDED.${ident(column)}`).join(', ')}`;
  await tx.query(`${insert} ON CONFLICT (${key.map(ident).join(', ')}) ${action}`, [data]);
}
