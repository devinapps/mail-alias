import { isIP } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { PG_POOL } from '../db/db.module';
import type { Tx } from '../db/transaction';

// Cả Pool của pg lẫn Tx của withTransaction đều có hình dạng này.
interface Queryable {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

// Tên hai role DB của DSN-1/DM-12 (SPEC-1/R-19): chỗ DUY NHẤT trong mã TypeScript. Migration 0004 là SQL tĩnh nên ghi
// cùng hai tên (test kiểm khớp). Chọn ở PLAN-1/TK-18; runbook TK-47 tạo hai role NOLOGIN trước lần migrate đầu rồi cấp
// LOGIN và đặt mật khẩu từ SSM (DSN-1/DEC-23).
export const AUDIT_DB_ROLES = {
  // role của api: chỉ INSERT và SELECT trên audit_entry
  api: 'mailalias_api',
  // role của job dọn audit: chỉ DELETE (kèm SELECT để đọc điều kiện theo cột at)
  cleanup: 'mailalias_audit_cleanup',
} as const;

// DSN-1/DM-47: loại sự kiện SPEC-4 thêm vào bảng audit chung. Các loại của SPEC-1 do task của PLAN-2 đặt tên.
export const AUDIT_ACTIONS = {
  featureSwitchChanged: 'feature_switch_changed',
  inviteProofSwitchChanged: 'invite_proof_switch_changed',
  backupRestored: 'backup_restored',
} as const;

// Giới hạn do kỹ sư chọn (spec không nêu): đủ rộng cho địa chỉ đã chuẩn hóa và tên công tắc, đủ hẹp để chặn dữ liệu lạc vào audit.
const MAX_ACTOR_TARGET_LENGTH = 512;
const MAX_ACTION_RESULT_LENGTH = 64;

// SPEC-1/DF-12: đúng các trường này và không trường nào khác. Không có chỗ cho mật khẩu hay dữ liệu tự do.
export interface AuditEntryInput {
  actor: string;
  target: string;
  // Địa chỉ nguồn của request (không nhận zone id dạng fe80::1%eth0); vắng với sự kiện do job hay lệnh ops tạo.
  sourceIp?: string | null;
  action: string;
  result: string;
}

const ALLOWED_FIELDS: ReadonlySet<string> = new Set(['actor', 'target', 'sourceIp', 'action', 'result']);

// Lỗi ghi audit: chỉ mang SQLSTATE (nếu có), không mang thông điệp, chi tiết, giá trị bản ghi hay lỗi gốc của DB
// (lỗi của pg có thể chứa dòng vi phạm hay chuỗi kết nối).
export class AuditAppendError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AuditAppendError';
    if (code !== undefined) this.code = code;
  }
}

function requireText(entry: Record<string, unknown>, field: string, maxLength: number): string {
  const value = entry[field];
  if (typeof value !== 'string' || value.trim() === '' || value.length > maxLength) {
    throw new AuditAppendError(`Bản ghi audit không hợp lệ: ${field}`);
  }
  return value;
}

function validate(input: unknown): { actor: string; target: string; sourceIp: string | null; action: string; result: string } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new AuditAppendError('Bản ghi audit không hợp lệ');
  }
  const entry = input as Record<string, unknown>;
  // Chỉ nêu tên trường lạ, không nêu giá trị (có thể là mật khẩu).
  const extra = Object.keys(entry).find((key) => !ALLOWED_FIELDS.has(key));
  if (extra !== undefined) throw new AuditAppendError(`Bản ghi audit không hợp lệ: trường không được phép ${extra}`);

  const sourceIp = entry.sourceIp ?? null;
  if (sourceIp !== null && (typeof sourceIp !== 'string' || sourceIp.includes('%') || isIP(sourceIp) === 0)) {
    throw new AuditAppendError('Bản ghi audit không hợp lệ: sourceIp');
  }
  return {
    actor: requireText(entry, 'actor', MAX_ACTOR_TARGET_LENGTH),
    target: requireText(entry, 'target', MAX_ACTOR_TARGET_LENGTH),
    sourceIp,
    action: requireText(entry, 'action', MAX_ACTION_RESULT_LENGTH),
    result: requireText(entry, 'result', MAX_ACTION_RESULT_LENGTH),
  };
}

// DSN-1/CMP-11: bản ghi audit chỉ thêm.
@Injectable()
export class AuditService {
  constructor(@Inject(PG_POOL) private readonly pool: Queryable) {}

  // SPEC-1/R-19, DSN-1/RZ-19: đúng một câu INSERT, tham số hóa hoàn toàn (không nối chuỗi SQL), không SELECT, UPDATE hay
  // DELETE; role DB của api cũng không có quyền UPDATE và DELETE. `at` do DB đặt (now()). Truyền `tx` của withTransaction
  // để bản ghi cùng giao dịch với việc được ghi lại (rollback thì bản ghi mất theo); không truyền thì dùng pool.
  // Người gọi gọi đúng một lần cho mỗi sự kiện.
  async append(entry: AuditEntryInput, tx?: Tx): Promise<void> {
    const { actor, target, sourceIp, action, result } = validate(entry);
    const runner = tx ?? this.pool;
    try {
      await runner.query(
        'INSERT INTO audit_entry (actor, target, source_ip, action, result) VALUES ($1, $2, $3, $4, $5)',
        [actor, target, sourceIp, action, result],
      );
    } catch (error) {
      const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
      throw new AuditAppendError('Không ghi được bản ghi audit', typeof code === 'string' ? code : undefined);
    }
  }
}
