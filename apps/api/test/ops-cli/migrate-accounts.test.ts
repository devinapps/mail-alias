import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import type { CliIo } from '../../src/ops-cli/main';
import type { LegacyAccount, LegacyAccountSource } from '../../src/ops-cli/legacy/legacy-account-source';
import { createMigrateAccountsCommand } from '../../src/ops-cli/migrate-accounts.command';
import { seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const OLD_PASSWORD = 'Old1234!';
const HUB_ADDRESS = 'hub-old@hub.example.test';

describe('chuyển tài khoản từ app cũ (SPEC-1/R-20, DSN-1/RZ-20)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  const bcryptHash = bcrypt.hashSync(OLD_PASSWORD, 10);

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool, { address: HUB_ADDRESS });
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
  });

  const legacy = (fields: Partial<LegacyAccount> & { address: string }): LegacyAccount => ({
    displayName: 'Ten Cu',
    role: 'alias',
    state: 'enabled',
    passwordHash: bcryptHash,
    mustChangePassword: false,
    hubAddress: HUB_ADDRESS,
    ...fields,
  });
  const run = async (accounts: LegacyAccount[], args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
    const source: LegacyAccountSource = { list: async () => accounts };
    const command = createMigrateAccountsCommand({ logger: createLogger({ stream: { write: () => undefined } }), source, open: () => ({ pool, close: async () => undefined }) });
    const code = await command.run(args, io);
    return { code, out, err };
  };
  const login = (address: string, password = OLD_PASSWORD) =>
    fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password }) });
  const row = async (address: string) =>
    (await pool.query<{ password_hash: string; state: string; must_change_password: boolean; role: string; hub_id: string | null; display_name: string }>('SELECT * FROM account WHERE address = $1', [address])).rows[0];

  it('SPEC-1/AC-43 alias có băm bcrypt từ app cũ: sau khi chuyển, "Old1234!" đăng nhập được; vai trò, hub, tên khớp; băm chép nguyên', async () => {
    const result = await run([legacy({ address: 'Alias.One@Company-Domain', displayName: 'Nguyen Van A' })], ['--apply']);
    expect(result.code).toBe(0);
    const stored = await row('alias.one@company-domain');
    expect(stored).toMatchObject({ password_hash: bcryptHash, role: 'alias', hub_id: hubId, display_name: 'Nguyen Van A', state: 'enabled' });
    expect((await login('alias.one@company-domain')).status).toBe(200);
  });

  it('SPEC-1/AC-44 admin của app cũ: sau khi chuyển đăng nhập được và vai trò admin, không có hub', async () => {
    await run([legacy({ address: 'boss@company-domain', role: 'admin', hubAddress: null })], ['--apply']);
    const response = await login('boss@company-domain');
    expect(response.status).toBe(200);
    expect((await row('boss@company-domain'))!.role).toBe('admin');
    const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0]!;
    const session = await fetch(`${harness.baseUrl}/api/auth/session`, { headers: { cookie } });
    expect(((await session.json()) as { role: string }).role).toBe('admin');
  });

  it('SPEC-1/AC-44 --skip-existing: alias đã do migrate chuyển trước thì bỏ qua, admin vẫn được chuyển và đăng nhập được; mặc định vẫn dừng vì already_exists', async () => {
    await pool.query(
      `INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
       VALUES ('alias.da.co@company-domain', 'Ten Cu', 'alias', 'setup_incomplete', $1, 1, false, $2)`,
      [bcryptHash, hubId],
    );
    const accounts = [legacy({ address: 'alias.da.co@company-domain' }), legacy({ address: 'boss2@company-domain', role: 'admin', hubAddress: null })];

    const refused = await run(accounts, ['--apply']);
    expect(refused.code).toBe(1);
    expect(refused.out.join('\n')).toContain('already_exists');
    expect(await row('boss2@company-domain')).toBeUndefined();

    const prepared = await run(accounts, ['--prepare', '--skip-existing']);
    expect(prepared.code).toBe(0);
    expect(prepared.out.join('\n')).toContain('1 tài khoản sẵn sàng');

    const applied = await run(accounts, ['--apply', '--skip-existing']);
    expect(applied.code).toBe(0);
    expect(applied.out.join('\n')).toContain('đã chuyển 1 tài khoản');
    expect((await row('alias.da.co@company-domain'))!.state).toBe('setup_incomplete');
    expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0].n).toBe(2);
    expect((await row('boss2@company-domain'))!.role).toBe('admin');
    expect((await login('boss2@company-domain')).status).toBe(200);

    // Chạy lại: không còn gì để chuyển, không lỗi, không thêm dòng.
    const again = await run(accounts, ['--apply', '--skip-existing']);
    expect(again.code).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0].n).toBe(2);
    // Cờ đứng một mình, không có --prepare hay --apply: dùng sai.
    expect((await run(accounts, ['--skip-existing'])).code).toBe(2);
  });

  it('SPEC-1/AC-89 alias tắt vẫn tắt, cờ phải đổi mật khẩu giữ, phiên cũ 401, băm bcrypt của E thành Argon2id sau lần đăng nhập đúng', async () => {
    await run([legacy({ address: 'other@company-domain' })], ['--apply']);
    expect((await login('other@company-domain')).status).toBe(200);
    const before = (await pool.query('SELECT count(*)::int AS n FROM session')).rows[0].n;
    expect(before).toBe(1);
    await run(
      [
        legacy({ address: 'off@company-domain', state: 'disabled' }),
        legacy({ address: 'must@company-domain', mustChangePassword: true }),
        legacy({ address: 'e@company-domain' }),
      ],
      ['--apply'],
    );
    expect((await row('off@company-domain'))!.state).toBe('disabled');
    expect((await login('off@company-domain')).status).toBe(401);
    expect((await row('must@company-domain'))!.must_change_password).toBe(true);
    // Phiên đang sống của một tài khoản khác ở app mới không bị lệnh đụng tới, lệnh không tạo phiên nào, và cookie của app cũ (không có dòng nào) bị từ chối.
    expect((await pool.query('SELECT count(*)::int AS n FROM session')).rows[0].n).toBe(before);
    const old = await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie: 'mailalias_session=phien-cu-cua-app-cu' } });
    expect(old.status).toBe(401);

    expect((await row('e@company-domain'))!.password_hash).toMatch(/^\$2[aby]\$10\$/);
    expect((await login('e@company-domain')).status).toBe(200);
    expect((await row('e@company-domain'))!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it('SPEC-1/AC-90 bước chuẩn bị liệt kê đúng 4 bản ghi (hai địa chỉ trùng sau chuẩn hóa, tên rỗng, tên 101 ký tự), không chép gì; địa chỉ khác được lưu chữ thường', async () => {
    const accounts = [
      legacy({ address: 'A@company-domain' }),
      legacy({ address: 'a@company-domain' }),
      legacy({ address: 'blank@company-domain', displayName: '' }),
      legacy({ address: 'long@company-domain', displayName: 'x'.repeat(101) }),
      legacy({ address: 'Fine@Company-Domain' }),
    ];
    const prepared = await run(accounts, ['--prepare']);
    expect(prepared.code).toBe(1);
    const lines = prepared.out.filter((line) => line.includes('@company-domain'));
    expect(lines).toHaveLength(4);
    expect(lines.join('\n')).not.toContain('fine@');
    expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0].n).toBe(0);

    // --apply cũng dừng khi danh sách khác rỗng.
    expect((await run(accounts, ['--apply'])).code).toBe(1);
    expect((await pool.query('SELECT count(*)::int AS n FROM account')).rows[0].n).toBe(0);

    // Sau khi admin xử lý (bỏ bốn bản ghi): chạy được và địa chỉ còn lại lưu chữ thường.
    expect((await run([accounts[4]!], ['--apply'])).code).toBe(0);
    expect((await row('fine@company-domain'))!.state).toBe('enabled');
  });

  it('SPEC-1/AC-91 lịch sử bảo mật của alias sau khi chuyển không có mục nào trước ngày chuyển', async () => {
    await run([legacy({ address: 'hist@company-domain' })], ['--apply']);
    expect((await pool.query('SELECT count(*)::int AS n FROM security_history WHERE account_id = (SELECT id FROM account WHERE address = $1)', ['hist@company-domain'])).rows[0].n).toBe(0);
    const response = await login('hist@company-domain');
    const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0]!;
    const migratedAt = Date.now();
    const history = await fetch(`${harness.baseUrl}/api/me/security-history`, { headers: { cookie } });
    expect(history.status).toBe(200);
    const entries = (await history.json()) as { at: string }[];
    expect(Array.isArray(entries)).toBe(true);
    // Chỉ có mục do chính lần đăng nhập vừa rồi tạo (nếu có); không mục nào có thời điểm trước lần chuyển.
    expect(entries.every((entry) => new Date(entry.at).getTime() >= migratedAt - 60_000)).toBe(true);
    expect(entries.length).toBeLessThanOrEqual(1);
  });

  it('DSN-1/RZ-20 hub không có trong bảng hub hoặc địa chỉ đã tồn tại ở app mới: nằm trong danh sách xử lý và lệnh dừng, không chép dòng nào', async () => {
    await run([legacy({ address: 'taken@company-domain' })], ['--apply']);
    const result = await run([legacy({ address: 'new@company-domain', hubAddress: 'khong-co@hub.example.test' }), legacy({ address: 'Taken@Company-Domain' })], ['--apply']);
    expect(result.code).toBe(1);
    expect(result.out.filter((line) => line.toLowerCase().includes('@company-domain'))).toHaveLength(2);
    expect(await row('new@company-domain')).toBeUndefined();
  });

  it('DSN-1/RZ-20 alias không có hub trong nguồn nằm trong danh sách xử lý; tên được chép nguyên văn (không cắt khoảng trắng)', async () => {
    const result = await run([legacy({ address: 'nohub@company-domain', hubAddress: null })], ['--apply']);
    expect(result.code).toBe(1);
    expect(result.out.join('\n')).toContain('alias_without_hub');
    expect((await run([legacy({ address: 'sp@company-domain', displayName: '  Ten Co Cach  ' })], ['--apply'])).code).toBe(0);
    expect((await row('sp@company-domain'))!.display_name).toBe('  Ten Co Cach  ');
  });

  it('DSN-1/RZ-20 dùng sai: không có --prepare hay --apply thì exit 2', async () => {
    expect((await run([], [])).code).toBe(2);
    expect((await run([], ['--sai'])).code).toBe(2);
  });
});
