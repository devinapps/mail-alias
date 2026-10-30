import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { withTransaction } from '../../src/db/transaction';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

type Row = Record<string, unknown>;

// DSN-1/RZ-18, SPEC-1/R-18: mỗi kiểu cập nhật chỉ đổi đúng các cột của nó; hub, lịch, thư mục file và tài khoản Google liên kết (các dòng
// provisioning_step) trước sau như nhau.
describe('cập nhật thuộc tài khoản không đụng thuộc tính khác (SPEC-1/R-18, DSN-1/RZ-18)', () => {
  let harness: Harness;
  let pool: Pool;
  let accounts: AccountRepository;
  let hasher: PasswordHasher;
  let hubId: string;
  let otherHub: string;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    accounts = harness.app.get(AccountRepository, { strict: false });
    hasher = harness.app.get(PasswordHasher, { strict: false });
    hubId = await seedHub(pool);
    otherHub = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());

  async function fixture() {
    const { account } = await seedAccount(pool, { hubId, displayName: 'Ten Cu' });
    for (const step of ['group', 'send_as', 'calendar', 'drive_folder']) {
      await pool.query("INSERT INTO provisioning_step (account_id, step, status, finished_at) VALUES ($1, $2, 'done', now())", [account.id, step]);
    }
    return account;
  }
  const snapshot = async (id: string) => ({
    account: (await pool.query<Row>('SELECT * FROM account WHERE id = $1', [id])).rows[0]!,
    steps: (await pool.query<Row>('SELECT * FROM provisioning_step WHERE account_id = $1 ORDER BY step', [id])).rows,
  });
  const changedColumns = (before: Row, after: Row): string[] => Object.keys(after).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key])).sort();

  // Mỗi kiểu cập nhật: hàm áp dụng và đúng tập cột được phép đổi.
  const cases: [string, (id: string, tx: Parameters<Parameters<typeof withTransaction>[1]>[0]) => Promise<void>, string[]][] = [
    ['mật khẩu tự đổi', async (id, tx) => void (await accounts.setPassword(tx, id, await hasher.hash('Bb2@bbbbb'), false)), ['password_hash', 'password_version']],
    ['mật khẩu tạm (admin đặt lại)', async (id, tx) => void (await accounts.setPassword(tx, id, await hasher.hash('Cc3#ccccc'), true)), ['must_change_password', 'password_hash', 'password_version']],
    ['tắt', (id, tx) => accounts.setState(tx, id, 'disabled'), ['state']],
    ['tắt kèm cờ', (id, tx) => accounts.setState(tx, id, 'disabled', { disabledBeforeMove: true }), ['disabled_before_move', 'state']],
    ['tắt kèm cả hai cờ', (id, tx) => accounts.setState(tx, id, 'disabled', { migratedDisabled: true, disabledBeforeMove: true }), ['disabled_before_move', 'migrated_disabled', 'state']],
    ['vai trò', (id, tx) => accounts.setRole(tx, id, 'admin'), ['role']],
    ['hub', (id, tx) => accounts.setHub(tx, id, otherHub), ['hub_id']],
    ['tên hiển thị', (id, tx) => accounts.setDisplayName(tx, id, 'Ten Moi'), ['display_name']],
  ];

  for (const [name, apply, expected] of cases) {
    it(`SPEC-1/AC-38 ${name}: chỉ đổi ${expected.join(', ')}; mọi cột khác, lịch, thư mục file và tài khoản Google liên kết giữ nguyên`, async () => {
      const account = await fixture();
      const before = await snapshot(account.id);
      await withTransaction(pool, (tx) => apply(account.id, tx));
      const after = await snapshot(account.id);
      // password_version là cột tăng: với mật khẩu phải tăng đúng 1.
      expect(changedColumns(before.account, after.account)).toEqual(expected);
      expect(after.steps).toEqual(before.steps);
      if (expected.includes('password_version')) expect(Number(after.account.password_version)).toBe(Number(before.account.password_version) + 1);
    });
  }

  it('SPEC-1/AC-38 mật khẩu tạm đặt lên tài khoản đang phải đổi mật khẩu: chỉ password_hash và password_version đổi (cờ giữ true)', async () => {
    const account = await fixture();
    await pool.query('UPDATE account SET must_change_password = true WHERE id = $1', [account.id]);
    const before = await snapshot(account.id);
    await withTransaction(pool, async (tx) => void (await accounts.setPassword(tx, account.id, await hasher.hash('Dd4$ddddd'), true)));
    expect(changedColumns(before.account, (await snapshot(account.id)).account)).toEqual(['password_hash', 'password_version']);
  });

  it('SPEC-1/AC-38 tắt rồi bật lại và cấp vai trò admin liên tiếp: sau mỗi bước chỉ cột của bước đó đổi, hub và các bước cấp phát giữ nguyên', async () => {
    const account = await fixture();
    const start = await snapshot(account.id);
    await withTransaction(pool, (tx) => accounts.setState(tx, account.id, 'disabled'));
    await withTransaction(pool, (tx) => accounts.setState(tx, account.id, 'enabled'));
    await withTransaction(pool, (tx) => accounts.setRole(tx, account.id, 'admin'));
    const end = await snapshot(account.id);
    expect(changedColumns(start.account, end.account)).toEqual(['role']);
    expect(end.account.hub_id).toBe(hubId);
    expect(end.steps).toEqual(start.steps);
  });

  it('DSN-1/RZ-18 không có hàm cập nhật cả thực thể: mọi hàm set* của kho nhận đúng một nhóm thuộc tính', () => {
    const setters = Object.getOwnPropertyNames(AccountRepository.prototype).filter((name) => name.startsWith('set')).sort();
    expect(setters).toEqual(['setDisplayName', 'setHub', 'setPassword', 'setRole', 'setState']);
    // Số câu UPDATE account trong kho: năm hàm set* và rehash (nâng cấp băm cùng mật khẩu, không phải đổi mật khẩu); thêm câu UPDATE thứ bảy phải qua đây.
    const source = readFileSync(join(__dirname, '../../src/accounts/account.repository.ts'), 'utf8');
    expect(source.match(/UPDATE account\b/g)).toHaveLength(6);
  });
});
