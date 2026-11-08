import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { DirectoryClient } from '../../src/google/directory.client';
import { DIRECTORY_CONFLICT_CODE, DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-17, DSN-1/API-32, SPEC-2/X-02: tạo login admin dùng cùng kiểm đầu vào (R-02) và kiểm directory (R-03) như alias, không hub, không giữ chỗ.
const PASSWORD = 'Aa1!aaaa';
const STRONG = 'Mk9!mkmkmk';
const DOMAIN = BASE_CONFIG_VALUES.allowedDomain;
const OUTSIDE_DOMAIN = ['gmail', 'com'].join('.');
const at = (local: string, domain: string = DOMAIN): string => `${local}@${domain}`;
const NEW_ADMIN = at('an.admin');

interface ErrorBody {
  code: string;
  details?: { errors?: Record<string, string[]>; holder?: string };
}

const stub = { google: new FakeGoogle() };

// Bộ kiểm directory thật chạy trên máy chủ Google giả (HTTP thật); AppModule chưa có client Google nên test cấp bộ kiểm qua module toàn cục.
@Global()
@Module({
  providers: [
    {
      provide: DirectoryConflictChecker,
      useFactory: () =>
        new DirectoryConflictChecker(
          new DirectoryClient({ getAccessToken: async () => 'test-token' } as never, {
            directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin,
            baseUrl: stub.google.baseUrl,
            groupsSettingsBaseUrl: stub.google.baseUrl,
          }),
        ),
    },
  ],
  exports: [DirectoryConflictChecker],
})
class DirectoryStubModule {}

describe('tạo login admin (DSN-1/API-32, SPEC-2/X-02)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let cookie: string;

  const loginAs = async (address: string, password = PASSWORD) =>
    fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password }) });

  beforeAll(async () => {
    await stub.google.start();
    harness = await startHarness([DirectoryStubModule]);
    pool = harness.pool;
    hubId = await seedHub(pool);
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const login = await loginAs(admin.address);
    expect(login.status).toBe(200);
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    // hub-1 enabled đang giữ 10 alias (10/30).
    for (let i = 0; i < 10; i += 1) await seedAccount(pool, { hubId });
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await stub.google.stop();
  });
  beforeEach(async () => {
    stub.google.reset();
    await pool.query('DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE address LIKE $1)', [at('%.admin')]);
    await pool.query('DELETE FROM account WHERE address LIKE $1', [at('%.admin')]);
    await pool.query("DELETE FROM audit_entry WHERE action = 'create_admin'");
  });

  const create = (body: unknown, withCookie: string | undefined = cookie) =>
    fetch(`${harness.baseUrl}/api/admin/admins`, { method: 'POST', headers: { 'content-type': 'application/json', ...(withCookie ? { cookie: withCookie } : {}) }, body: JSON.stringify(body) });
  const valid = (fields: Record<string, unknown> = {}) => ({ address: NEW_ADMIN, display_name: 'An Admin', password: STRONG, ...fields });
  const count = async (sql: string, params: unknown[] = []) => Number((await pool.query<{ n: string }>(sql, params)).rows[0]!.n);
  const auditRows = async () => (await pool.query<{ target: string; result: string }>("SELECT target, result FROM audit_entry WHERE action = 'create_admin' ORDER BY at, id")).rows;
  const adminRows = async () => count("SELECT count(*) AS n FROM account WHERE address LIKE $1", [at('%.admin')]);

  // Từ chối trước mọi INSERT: không hàng account mới, không giữ chỗ, tải hub-1 vẫn 10.
  async function expectNothingWritten() {
    expect(await adminRows()).toBe(0);
    expect(await count('SELECT count(*) AS n FROM slot_reservation')).toBe(0);
    expect(await count('SELECT count(*) AS n FROM account WHERE hub_id = $1', [hubId])).toBe(10);
  }

  it('SPEC-2/AC-40 hub-1 enabled 10/30, "an.admin" chưa ai giữ: admin tạo login admin không chọn hub, 201 enabled không hub, tải hub-1 vẫn 10', async () => {
    const response = await create(valid());
    expect(response.status).toBe(201);
    const body = (await response.json()) as { account_id: string; state: string; hub: unknown };
    expect(body).toEqual({ account_id: expect.any(String), state: 'enabled', hub: null });

    const { rows } = await pool.query<{ role: string; state: string; hub_id: string | null; address: string; display_name: string; password_hash: string; must_change_password: boolean }>(
      'SELECT role, state, hub_id, address, display_name, password_hash, must_change_password FROM account WHERE id = $1',
      [body.account_id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: 'admin', state: 'enabled', hub_id: null, address: NEW_ADMIN, display_name: 'An Admin', must_change_password: false });
    // DSN-1/RZ-03: mật khẩu được băm, không lưu nguyên văn.
    expect(rows[0]!.password_hash).not.toContain(STRONG);
    expect(await new PasswordHasher().verify(rows[0]!.password_hash, STRONG)).toBe(true);

    // SPEC-2/R-11: tải hub-1 vẫn 10, không giữ chỗ.
    expect(await count('SELECT count(*) AS n FROM account WHERE hub_id = $1', [hubId])).toBe(10);
    expect(await count('SELECT count(*) AS n FROM slot_reservation')).toBe(0);
    // Admin không có hộp thư: kiểm directory chỉ đọc, Google không nhận lệnh ghi nào.
    expect(stub.google.callCount()).toBeGreaterThan(0);
    expect(stub.google.calls.every((call) => call.method === 'GET')).toBe(true);
    // Enabled ngay: đăng nhập được.
    expect((await loginAs(NEW_ADMIN, STRONG)).status).toBe(200);
  });

  it('SPEC-2/AC-40 địa chỉ và tên được bỏ ký tự trắng hai đầu, địa chỉ lưu chữ thường như alias', async () => {
    const response = await create(valid({ address: `  ${at('An.Admin', 'Example.Invalid')}  `, display_name: '  An Admin  ' }));
    expect(response.status).toBe(201);
    const { rows } = await pool.query<{ address: string; display_name: string }>('SELECT address, display_name FROM account WHERE address LIKE $1', [at('%.admin')]);
    expect(rows).toEqual([{ address: NEW_ADMIN, display_name: 'An Admin' }]);
  });

  it('SPEC-2/AC-40 audit đúng một dòng create_admin với target là địa chỉ đã chuẩn hóa, không chứa mật khẩu', async () => {
    expect((await create(valid({ address: ` ${at('An.Admin')} ` }))).status).toBe(201);
    const audit = await auditRows();
    expect(audit).toEqual([{ target: NEW_ADMIN, result: 'success' }]);
    const raw = JSON.stringify((await pool.query("SELECT * FROM audit_entry WHERE action = 'create_admin'")).rows);
    expect(raw).not.toContain(STRONG);
  });

  it('DSN-1/API-32 đầu vào sai gom mọi lỗi như alias (địa chỉ ngoài domain, tên 101 ký tự, mật khẩu yếu): 400 INVALID_ACCOUNT_INPUT, không INSERT, không lời gọi Google, một dòng audit', async () => {
    const response = await create(valid({ address: at('an.admin', OUTSIDE_DOMAIN), display_name: 'a'.repeat(101), password: 'abc123' }));
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorBody;
    expect(body.code).toBe('INVALID_ACCOUNT_INPUT');
    expect(body.details?.errors).toEqual({
      address: ['domain_not_allowed'],
      display_name: ['too_long'],
      password: ['too_short', 'missing_uppercase', 'missing_special'],
    });
    expect(stub.google.callCount()).toBe(0);
    await expectNothingWritten();
    expect(await auditRows()).toEqual([{ target: at('an.admin', OUTSIDE_DOMAIN), result: 'invalid_account_input' }]);
  });

  it('DSN-1/API-32 thiếu mọi trường: 400, không có lỗi hub_id (login admin không có hub), không ghi gì', async () => {
    const response = await create({});
    expect(response.status).toBe(400);
    const errors = ((await response.json()) as ErrorBody).details?.errors;
    expect(Object.keys(errors ?? {}).sort()).toEqual(['address', 'display_name', 'password']);
    expect(stub.google.callCount()).toBe(0);
    await expectNothingWritten();
  });

  it('SPEC-2/R-03 địa chỉ là user Workspace, alias của user hay group: 409 DIRECTORY_ADDRESS_CONFLICT nêu loại bên giữ, không INSERT, Google không bị ghi, một dòng audit mỗi lần', async () => {
    const owner = at('owner-primary');
    stub.google.addUser(owner);
    stub.google.addUserAlias(owner, NEW_ADMIN);
    const aliasHeld = await create(valid());
    expect(aliasHeld.status).toBe(409);
    expect(await aliasHeld.json()).toMatchObject({ code: DIRECTORY_CONFLICT_CODE, details: { holder: 'workspace_user_alias' } });

    stub.google.reset();
    stub.google.addUser(NEW_ADMIN, { isMailboxSetup: true });
    const userHeld = await create(valid());
    expect(userHeld.status).toBe(409);
    expect(((await userHeld.json()) as ErrorBody).details).toEqual({ holder: 'workspace_user', address: NEW_ADMIN });

    stub.google.reset();
    stub.google.addGroup(NEW_ADMIN);
    const groupHeld = await create(valid());
    expect(groupHeld.status).toBe(409);
    expect(((await groupHeld.json()) as ErrorBody).details).toEqual({ holder: 'group', address: NEW_ADMIN });

    expect(stub.google.calls.every((call) => call.method === 'GET')).toBe(true);
    await expectNothingWritten();
    expect(await auditRows()).toEqual([
      { target: NEW_ADMIN, result: 'directory_address_conflict' },
      { target: NEW_ADMIN, result: 'directory_address_conflict' },
      { target: NEW_ADMIN, result: 'directory_address_conflict' },
    ]);
  });

  it('SPEC-2/R-03 địa chỉ đã có tài khoản trong app mà directory trống: 409 ACCOUNT_ADDRESS_EXISTS, không đổi tài khoản cũ', async () => {
    const existing = (await seedAccount(pool, { address: NEW_ADMIN, hubId })).account;
    const response = await create(valid());
    expect(response.status).toBe(409);
    expect(((await response.json()) as ErrorBody).code).toBe('ACCOUNT_ADDRESS_EXISTS');
    const { rows } = await pool.query<{ role: string; hub_id: string }>('SELECT role, hub_id FROM account WHERE address = $1', [NEW_ADMIN]);
    expect(rows).toEqual([{ role: 'alias', hub_id: hubId }]);
    expect(existing.role).toBe('alias');
  });

  it('SPEC-2/R-03 Google chưa trả lời được thì lỗi đi tiếp, không coi địa chỉ là trống: không INSERT', async () => {
    stub.google.failNext('users.get', { status: 503 });
    const response = await create(valid());
    expect(response.status).toBeGreaterThanOrEqual(500);
    await expectNothingWritten();
  });

  it('SPEC-2/P-02 phiên alias nhận 403 và không có phiên nhận 401: không INSERT, không lời gọi Google', async () => {
    const aliasCaller = (await seedAccount(pool, { hubId })).account;
    const aliasLogin = await loginAs(aliasCaller.address);
    const aliasCookie = (aliasLogin.headers.get('set-cookie') ?? '').split(';')[0]!;
    expect((await create(valid(), aliasCookie)).status).toBe(403);
    expect((await create(valid(), '')).status).toBe(401);
    expect(stub.google.callCount()).toBe(0);
    expect(await adminRows()).toBe(0);
    expect(await count('SELECT count(*) AS n FROM slot_reservation')).toBe(0);
    await pool.query('DELETE FROM session WHERE account_id = $1', [aliasCaller.id]);
    await pool.query('DELETE FROM account WHERE id = $1', [aliasCaller.id]);
    // hub-1 vẫn đúng 10 alias seed.
    expect(await count('SELECT count(*) AS n FROM account WHERE hub_id = $1', [hubId])).toBe(10);
  });
});

describe('tạo login admin khi chưa có bộ kiểm directory (DSN-1/API-32)', () => {
  let harness: Harness;
  let cookie: string;

  beforeAll(async () => {
    harness = await startHarness();
    const admin = (await seedAccount(harness.pool, { role: 'admin', hubId: null })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: admin.address, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  }, 240_000);
  afterAll(async () => harness?.close());

  it('SPEC-2/R-03 không bỏ qua kiểm directory: đầu vào hợp lệ mà chưa nối Google nhận 501 NOT_IMPLEMENTED, không tạo tài khoản; đầu vào sai vẫn 400', async () => {
    const send = (body: unknown) =>
      fetch(`${harness.baseUrl}/api/admin/admins`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    const before = Number((await harness.pool.query<{ n: string }>('SELECT count(*) AS n FROM account')).rows[0]!.n);
    const response = await send({ address: testAddress('moi.admin'), display_name: 'An', password: STRONG });
    expect(response.status).toBe(501);
    expect(((await response.json()) as ErrorBody).code).toBe('NOT_IMPLEMENTED');
    expect((await send({ address: at('an', OUTSIDE_DOMAIN), display_name: 'An', password: STRONG })).status).toBe(400);
    expect(Number((await harness.pool.query<{ n: string }>('SELECT count(*) AS n FROM account')).rows[0]!.n)).toBe(before);
  });
});
