import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { AccountRepository, type Account, type NewAccount } from '../../src/accounts/account.repository';
import { PasswordHasher } from '../../src/auth/password-hasher';

// Bộ seed hub và tài khoản cho test có DB (migration đã chạy). Địa chỉ dựng lúc chạy trên miền .invalid, không viết
// literal địa chỉ (cùng quy ước với test/db, SPEC-4/AC-95).
export const testAddress = (local: string): string => `${local}@example.invalid`;

const uniqueLocal = (prefix: string): string => `${prefix}${randomUUID().replaceAll('-', '').slice(0, 12)}`;

export async function seedHub(pool: Pool, fields: Record<string, unknown> = {}): Promise<string> {
  const row = { address: testAddress(uniqueLocal('hub')), state: 'enabled', ...fields };
  const names = Object.keys(row);
  const result = await pool.query<{ id: string }>(
    `INSERT INTO hub (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(row),
  );
  return result.rows[0]!.id;
}

export interface SeedAccountInput extends Partial<Omit<NewAccount, 'passwordHash'>> {
  password?: string;
}

export interface SeededAccount {
  account: Account;
  password: string;
}

// Băm bằng PasswordHasher thật rồi thêm qua AccountRepository, như luồng của ứng dụng.
export async function seedAccount(
  pool: Pool,
  input: SeedAccountInput = {},
  hasher: PasswordHasher = new PasswordHasher(),
): Promise<SeededAccount> {
  const { password = 'Aa1!aaaa', ...fields } = input;
  const account = await new AccountRepository(pool).insert({
    address: testAddress(uniqueLocal('a')),
    displayName: 'Ten Hien Thi',
    role: 'alias',
    state: 'enabled',
    ...fields,
    passwordHash: await hasher.hash(password),
  });
  return { account, password };
}
