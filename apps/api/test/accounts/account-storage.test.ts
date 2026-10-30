import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { withTransaction } from '../../src/db/transaction';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
// Bảng account chỉ cần migration 0001 (các migration sau cần role của môi trường).
const MIGRATION_FILE = '0001_hub_account.sql';
const PASSWORDS = ['Aa1!aaaa', 'Bb2@bbbb', 'Cc3#cccc'] as const;

// Chuỗi PHC Argon2id: tham số, salt (base64 không đệm, khác rỗng), băm.
const PHC_ARGON2ID = /^\$argon2id\$v=19\$[mtp]=\d+,[mtp]=\d+,[mtp]=\d+\$([A-Za-z0-9+/]+)\$[A-Za-z0-9+/]+$/;

// Các dạng một mật khẩu có thể lộ ra nếu lưu dạng chữ hay mã hóa/mã hóa đảo ngược đơn giản.
const revealedForms = (password: string): string[] => {
  const bytes = Buffer.from(password, 'utf8');
  return [
    password,
    password.toLowerCase(),
    bytes.toString('base64'),
    bytes.toString('base64url'),
    bytes.toString('hex'),
    [...password].reverse().join(''),
  ];
};

describe('kho tài khoản (DSN-1/DM-05, DSN-1/RZ-03)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let repository: AccountRepository;
  let dir: string;
  const hasher = new PasswordHasher();

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'account-storage-'));
    copyFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), join(dir, MIGRATION_FILE));
    await runMigrations(pool, { dir });
    repository = new AccountRepository(pool);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM account');
  });

  it('SPEC-1/AC-04 3 tài khoản, đổi mật khẩu một lần: mỗi bản ghi có băm một chiều có salt, cùng mật khẩu khác băm, không mật khẩu nào đọc lại được', async () => {
    const [first, second, third] = await Promise.all(
      PASSWORDS.map((password) => seedAccount(pool, { password }, hasher)),
    );
    // Đổi mật khẩu một lần: tài khoản thứ ba đổi sang đúng mật khẩu của tài khoản thứ nhất.
    const sameHash = await hasher.hash(PASSWORDS[0]);
    await withTransaction(pool, (tx) => repository.setPassword(tx, third!.account.id, sameHash, false));

    const { rows } = await pool.query<Record<string, unknown> & { id: string; password_hash: string }>(
      'SELECT * FROM account',
    );
    expect(rows).toHaveLength(3);

    for (const row of rows) {
      const salt = PHC_ARGON2ID.exec(row.password_hash)?.[1];
      expect(salt, 'băm Argon2id có salt').toBeTruthy();
    }
    const salts = rows.map((row) => PHC_ARGON2ID.exec(row.password_hash)![1]);
    expect(new Set(salts).size).toBe(3);

    const hashOf = (id: string): string => rows.find((row) => row.id === id)!.password_hash;
    expect(hashOf(third!.account.id)).not.toBe(hashOf(first!.account.id));
    await expect(hasher.verify(hashOf(first!.account.id), PASSWORDS[0])).resolves.toBe(true);
    await expect(hasher.verify(hashOf(third!.account.id), PASSWORDS[0])).resolves.toBe(true);
    await expect(hasher.verify(hashOf(second!.account.id), PASSWORDS[1])).resolves.toBe(true);

    // Không cột nào của bất kỳ bản ghi nào chứa mật khẩu (kể cả mật khẩu cũ "Cc3#cccc") dạng chữ hay dạng giải mã được.
    const stored = rows.map((row) => JSON.stringify(row)).join('\n');
    for (const password of PASSWORDS) {
      for (const form of revealedForms(password)) {
        expect(stored).not.toContain(form);
      }
    }
  });

  it('DSN-1/DM-05 setPassword chỉ đổi password_hash, tăng password_version và đặt must_change_password', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId }, hasher);
    const before = (await pool.query('SELECT * FROM account WHERE id = $1', [account.id])).rows[0];

    const newHash = await hasher.hash('Bb2@bbbb');
    await expect(withTransaction(pool, (tx) => repository.setPassword(tx, account.id, newHash, true))).resolves.toBe(true);

    const after = (await pool.query('SELECT * FROM account WHERE id = $1', [account.id])).rows[0];
    expect(after).toEqual({
      ...before,
      password_hash: newHash,
      password_version: String(BigInt(before.password_version) + 1n),
      must_change_password: true,
    });
  });

  it('DSN-1/DM-05 setPassword cho id không tồn tại không đổi gì và trả false', async () => {
    const hash = await hasher.hash('Bb2@bbbb');
    await expect(withTransaction(pool, (tx) => repository.setPassword(tx, '00000000-0000-4000-8000-000000000000', hash, false))).resolves.toBe(false);
  });

  it('DSN-1/RZ-03 DTO tài khoản là whitelist không có password_hash', async () => {
    const { account } = await seedAccount(pool, { address: testAddress('whitelist') }, hasher);
    const hash = (await pool.query<{ password_hash: string }>('SELECT password_hash FROM account')).rows[0]!.password_hash;
    const found = await repository.findByAddress(testAddress('whitelist'));

    for (const dto of [account, found]) {
      expect(Object.keys(dto!).sort()).toEqual(
        [
          'address',
          'disabledBeforeMove',
          'displayName',
          'hubId',
          'id',
          'migratedDisabled',
          'mustChangePassword',
          'passwordVersion',
          'role',
          'state',
        ].sort(),
      );
      expect(JSON.stringify(dto)).not.toContain(hash);
    }
  });

  it('DSN-1/DM-05 tìm theo địa chỉ đã chuẩn hóa (trim, chữ thường); không có thì null', async () => {
    const { account } = await seedAccount(pool, { address: `  ${testAddress('MixedCase')} ` }, hasher);
    expect(account.address).toBe(testAddress('mixedcase'));

    await expect(repository.findByAddress(` ${testAddress('MIXEDCASE')}\t`)).resolves.toEqual(account);
    await expect(repository.findByAddress(testAddress('khong-co'))).resolves.toBeNull();
  });

  it('DSN-1/DM-05 findCredentialsByAddress trả băm tách khỏi DTO cho bước xác minh mật khẩu', async () => {
    const { account, password } = await seedAccount(pool, { address: testAddress('login') }, hasher);

    const found = await repository.findCredentialsByAddress(testAddress('LOGIN'));
    expect(found?.account).toEqual(account);
    await expect(hasher.verify(found!.passwordHash, password)).resolves.toBe(true);
    await expect(repository.findCredentialsByAddress(testAddress('khong-co'))).resolves.toBeNull();
  });
});
