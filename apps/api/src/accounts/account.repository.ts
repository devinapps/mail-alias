import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import type { Tx } from '../db/transaction';

export type AccountRole = 'alias' | 'admin';
export type AccountState = 'enabled' | 'disabled' | 'setup_incomplete' | 'cleanup_pending';

// DTO tài khoản: whitelist cột, không bao giờ có password_hash (DSN-1/RZ-03, DSN-1/DM-05).
export interface Account {
  id: string;
  address: string;
  displayName: string;
  role: AccountRole;
  state: AccountState;
  passwordVersion: string;
  mustChangePassword: boolean;
  hubId: string | null;
  migratedDisabled: boolean;
  disabledBeforeMove: boolean;
}

export interface NewAccount {
  address: string;
  displayName: string;
  role: AccountRole;
  state: AccountState;
  passwordHash: string;
  mustChangePassword?: boolean;
  hubId?: string | null;
}

// Chỉ dùng cho bước xác minh mật khẩu: băm tách khỏi DTO, không đi tiếp ra phản hồi hay log.
export interface AccountCredentials {
  account: Account;
  passwordHash: string;
}

interface AccountRow {
  id: string;
  address: string;
  display_name: string;
  role: AccountRole;
  state: AccountState;
  password_version: string;
  must_change_password: boolean;
  hub_id: string | null;
  migrated_disabled: boolean;
  disabled_before_move: boolean;
}

// Danh sách cột của DTO; SELECT không bao giờ dùng `*` để password_hash không lọt vào DTO.
const ACCOUNT_COLUMNS =
  'id, address, display_name, role, state, password_version, must_change_password, hub_id, migrated_disabled, disabled_before_move';

// DSN-1/RZ-01: địa chỉ so khớp trên giá trị trim().toLowerCase().
export const normalizeAddress = (address: string): string => address.trim().toLowerCase();

// SPEC-1/R-03: ánh xạ whitelist từ dòng ra DTO.
const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  address: row.address,
  displayName: row.display_name,
  role: row.role,
  state: row.state,
  passwordVersion: row.password_version,
  mustChangePassword: row.must_change_password,
  hubId: row.hub_id,
  migratedDisabled: row.migrated_disabled,
  disabledBeforeMove: row.disabled_before_move,
});

@Injectable()
export class AccountRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findByAddress(address: string): Promise<Account | null> {
    const { rows } = await this.pool.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM account WHERE address = $1`, [
      normalizeAddress(address),
    ]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async findById(id: string): Promise<Account | null> {
    const { rows } = await this.pool.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM account WHERE id = $1`, [id]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  // DSN-1/RZ-18: mỗi kiểu cập nhật là một câu UPDATE riêng với danh sách cột cố định; không có hàm cập nhật cả thực thể. Mật khẩu: password_hash,
  // password_version, must_change_password (setPassword); vai trò: role (setRole); tắt hoặc bật: state, migrated_disabled, disabled_before_move
  // (setState, hai cờ để null thì giữ nguyên); hub: hub_id (setHub); tên hiển thị: display_name (setDisplayName). Không hàm nào tự kết thúc phiên:
  // người gọi gọi SessionService.endAll trong cùng giao dịch khi RZ-10 đòi (mọi kiểu trừ tên hiển thị).
  async setState(tx: Tx, id: string, state: AccountState, flags: { migratedDisabled?: boolean; disabledBeforeMove?: boolean } = {}): Promise<void> {
    await tx.query(
      `UPDATE account SET state = $2, migrated_disabled = COALESCE($3, migrated_disabled), disabled_before_move = COALESCE($4, disabled_before_move) WHERE id = $1`,
      [id, state, flags.migratedDisabled ?? null, flags.disabledBeforeMove ?? null],
    );
  }

  async setHub(tx: Tx, id: string, hubId: string | null): Promise<void> {
    await tx.query('UPDATE account SET hub_id = $2 WHERE id = $1', [id, hubId]);
  }

  async setDisplayName(tx: Tx, id: string, displayName: string): Promise<void> {
    await tx.query('UPDATE account SET display_name = $2 WHERE id = $1', [id, displayName]);
  }

  // SPEC-1/R-18: đổi vai trò chỉ đổi cột role (hub, địa chỉ, trạng thái giữ nguyên).
  async setRole(tx: Tx, id: string, role: AccountRole): Promise<void> {
    await tx.query('UPDATE account SET role = $2 WHERE id = $1', [id, role]);
  }

  async findCredentialsById(id: string): Promise<AccountCredentials | null> {
    const { rows } = await this.pool.query<AccountRow & { password_hash: string }>(`SELECT ${ACCOUNT_COLUMNS}, password_hash FROM account WHERE id = $1`, [id]);
    return rows[0] ? { account: toAccount(rows[0]), passwordHash: rows[0].password_hash } : null;
  }

  async findCredentialsByAddress(address: string): Promise<AccountCredentials | null> {
    const { rows } = await this.pool.query<AccountRow & { password_hash: string }>(
      `SELECT ${ACCOUNT_COLUMNS}, password_hash FROM account WHERE address = $1`,
      [normalizeAddress(address)],
    );
    return rows[0] ? { account: toAccount(rows[0]), passwordHash: rows[0].password_hash } : null;
  }

  // password_version bắt đầu từ 1 (DSN-1/DM-05).
  async insert(input: NewAccount): Promise<Account> {
    const { rows } = await this.pool.query<AccountRow>(
      `INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $7)
       RETURNING ${ACCOUNT_COLUMNS}`,
      [
        normalizeAddress(input.address),
        input.displayName,
        input.role,
        input.state,
        input.passwordHash,
        input.mustChangePassword ?? false,
        input.hubId ?? null,
      ],
    );
    return toAccount(rows[0]!);
  }

  // DSN-1/RZ-21: khóa dòng và đọc lại password_version (và state) ngay trước khi mở phiên; null khi tài khoản không còn.
  async lockForLogin(tx: Tx, id: string): Promise<{ passwordVersion: string; state: AccountState } | null> {
    const { rows } = await tx.query<{ password_version: string; state: AccountState }>(
      'SELECT password_version, state FROM account WHERE id = $1 FOR UPDATE',
      [id],
    );
    return rows[0] ? { passwordVersion: rows[0].password_version, state: rows[0].state } : null;
  }

  // DSN-1/RZ-20: băm lại cùng mật khẩu theo tham số hiện tại; chỉ đổi password_hash, không tăng password_version (mật khẩu không đổi).
  async rehash(tx: Tx, id: string, passwordHash: string): Promise<void> {
    await tx.query('UPDATE account SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
  }

  // DSN-1/DM-05: chỉ đổi password_hash, password_version (tăng 1) và must_change_password; false khi không có id.
  async setPassword(id: string, passwordHash: string, mustChangePassword: boolean, tx?: Tx): Promise<boolean> {
    const runner: { query(text: string, values?: unknown[]): Promise<{ rowCount: number | null }> } = tx ?? this.pool;
    const result = await runner.query(
      `UPDATE account
       SET password_hash = $2, password_version = password_version + 1, must_change_password = $3
       WHERE id = $1`,
      [id, passwordHash, mustChangePassword],
    );
    return result.rowCount === 1;
  }
}
