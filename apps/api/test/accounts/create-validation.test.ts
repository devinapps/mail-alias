import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateAccountValidator } from '../../src/accounts/create-account.validator';
import { CREATE_ACCOUNT_PORT, type CreateAccountPort, type ValidatedAliasInput } from '../../src/accounts/ports';
import { validatePasswordPolicy } from '../../src/auth/password-policy';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-05, SPEC-2/R-02, DSN-1/RZ-23, DSN-1/API-31: kiểm đầu vào tạo alias trước mọi INSERT và mọi lời gọi Google.
const PASSWORD = 'Aa1!aaaa';
const STRONG = 'Mk9!mkmkmk';
const DOMAIN = BASE_CONFIG_VALUES.allowedDomain;
const OUTSIDE_DOMAIN = ['gmail', 'com'].join('.');
const at = (local: string, domain: string = DOMAIN): string => `${local}@${domain}`;
const NFC_E = 'é';
const NFD_E = 'é';

interface ErrorBody {
  code: string;
  details?: { errors?: Record<string, string[]> };
}

// Cổng cấp phát thay thế cho TK-15: làm đúng hai việc mà một lần tạo thật làm sau khi đầu vào đạt, một lời gọi tới Google giả và một INSERT account,
// để các test từ chối chứng minh "không INSERT, không gọi Google" bằng số lời gọi và số hàng chứ không bằng suy luận. INSERT thô (không qua
// AccountRepository vốn tự lowercase) để hàng lưu đúng giá trị validator đưa xuống; CHECK của DB là lớp chặn thứ hai.
const stub = {
  pool: undefined as unknown as Pool,
  google: new FakeGoogle(),
  received: [] as ValidatedAliasInput[],
};

const provisioningStub: CreateAccountPort = {
  async createAlias(input) {
    stub.received.push(input);
    await fetch(`${stub.google.baseUrl}/admin/directory/v1/users/${encodeURIComponent(input.address)}`, { headers: { authorization: 'Bearer stub' } });
    const { rows } = await stub.pool.query<{ id: string }>(
      `INSERT INTO account (address, display_name, role, state, password_hash, password_version, hub_id) VALUES ($1, $2, 'alias', 'setup_incomplete', $3, 1, $4) RETURNING id`,
      [input.address, input.displayName, '$argon2id$stub', input.hubId],
    );
    return { account_id: rows[0]!.id, state: 'setup_incomplete', steps: [] };
  },
};

@Global()
@Module({ providers: [{ provide: CREATE_ACCOUNT_PORT, useValue: provisioningStub }], exports: [CREATE_ACCOUNT_PORT] })
class ProvisioningStubModule {}

describe('kiểm đầu vào tạo alias (DSN-1/API-31, DSN-1/RZ-23, SPEC-2/R-02)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let cookie: string;

  beforeAll(async () => {
    await stub.google.start();
    harness = await startHarness([ProvisioningStubModule]);
    pool = harness.pool;
    stub.pool = pool;
    hubId = await seedHub(pool);
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: admin.address, password: PASSWORD }) });
    expect(login.status).toBe(200);
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    // hub-1 đang giữ 10 alias (10/30): mọi test từ chối phải thấy con số này nguyên vẹn.
    for (let i = 0; i < 10; i += 1) {
      await pool.query(`INSERT INTO account (address, display_name, role, state, password_hash, password_version, hub_id) VALUES ($1, 'Alias', 'alias', 'enabled', $2, 1, $3)`, [
        testAddress(`seed${i}`),
        '$argon2id$stub',
        hubId,
      ]);
    }
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await stub.google.stop();
  });
  beforeEach(async () => {
    stub.google.reset();
    stub.received.length = 0;
    await pool.query("DELETE FROM account WHERE hub_id = $1 AND address NOT LIKE 'seed%'", [hubId]);
  });

  const create = (body: unknown, withCookie: string | undefined = cookie) =>
    fetch(`${harness.baseUrl}/api/admin/aliases`, { method: 'POST', headers: { 'content-type': 'application/json', ...(withCookie ? { cookie: withCookie } : {}) }, body: JSON.stringify(body) });
  const valid = (fields: Record<string, unknown> = {}) => ({ address: at('an'), display_name: 'An', hub_id: hubId, password: STRONG, ...fields });
  const count = async (sql: string, params: unknown[] = []) => Number((await pool.query<{ n: string }>(sql, params)).rows[0]!.n);
  const auditRows = async () => (await pool.query<{ target: string; result: string }>("SELECT target, result FROM audit_entry WHERE action = 'create_alias' ORDER BY at, id")).rows;
  const errorsOf = async (response: Response) => ((await response.json()) as ErrorBody).details?.errors;

  // Chứng minh "từ chối trước mọi INSERT và mọi lời gọi Google": không hàng account mới, không slot_reservation, tải hub-1 vẫn 10,
  // cổng cấp phát chưa được gọi, Google giả không nhận lệnh nào.
  async function expectNothingWritten() {
    expect(stub.received).toEqual([]);
    expect(stub.google.callCount()).toBe(0);
    expect(await count("SELECT count(*) AS n FROM account WHERE role = 'alias' AND address NOT LIKE 'seed%'")).toBe(0);
    expect(await count('SELECT count(*) AS n FROM account WHERE hub_id = $1', [hubId])).toBe(10);
    expect(await count('SELECT count(*) AS n FROM slot_reservation')).toBe(0);
  }

  it('SPEC-2/AC-03 hub-1 enabled 10/30, tên hiển thị dài đúng 100 ký tự: tài khoản được tạo với đủ 100 ký tự', async () => {
    const name = 'a'.repeat(100);
    const response = await create(valid({ display_name: name }));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ state: 'setup_incomplete' });
    const { rows } = await pool.query<{ display_name: string }>('SELECT display_name FROM account WHERE address = $1', [at('an')]);
    expect(rows).toHaveLength(1);
    expect([...rows[0]!.display_name]).toHaveLength(100);
  });

  it('SPEC-2/AC-04 hub-1 enabled 10/30, tên hiển thị dài 101 ký tự: 400, không tài khoản, tải hub-1 vẫn 10, không lệnh nào tới Google, một bản ghi audit kết quả từ chối', async () => {
    const auditBefore = (await auditRows()).length;
    const response = await create(valid({ display_name: 'a'.repeat(101) }));
    expect(response.status).toBe(400);
    expect(await errorsOf(response)).toEqual({ display_name: ['too_long'] });
    await expectNothingWritten();
    const audit = await auditRows();
    expect(audit).toHaveLength(auditBefore + 1);
    expect(audit.at(-1)).toEqual({ target: at('an'), result: 'invalid_account_input' });
  });

  it('SPEC-2/AC-04 độ dài đếm sau chuẩn hóa NFC: 101 chữ é nhập dạng tách dấu (202 điểm mã) vẫn bị từ chối, không ghi gì', async () => {
    const response = await create(valid({ display_name: NFD_E.repeat(101) }));
    expect(response.status).toBe(400);
    expect(await errorsOf(response)).toEqual({ display_name: ['too_long'] });
    await expectNothingWritten();
  });

  it('SPEC-2/AC-04 tên hiển thị rỗng hoặc chỉ có ký tự trắng bị từ chối với lỗi empty, không ghi gì', async () => {
    for (const name of ['', '   \t ']) {
      const response = await create(valid({ display_name: name }));
      expect(response.status).toBe(400);
      expect(await errorsOf(response)).toEqual({ display_name: ['empty'] });
    }
    await expectNothingWritten();
  });

  it('SPEC-2/AC-05 domain cấu hình là example.invalid, admin tạo alias "An.Nguyen@Example.Invalid": tài khoản lưu địa chỉ chữ thường', async () => {
    const response = await create(valid({ address: at('An.Nguyen', 'Example.Invalid') }));
    expect(response.status).toBe(202);
    expect(stub.received.map((input) => input.address)).toEqual([at('an.nguyen')]);
    const { rows } = await pool.query<{ address: string }>('SELECT address FROM account WHERE address ILIKE $1', [at('an.nguyen')]);
    expect(rows.map((row) => row.address)).toEqual([at('an.nguyen')]);
  });

  it('SPEC-2/AC-06 domain cấu hình là example.invalid, admin tạo alias ngoài domain: 400 với lỗi địa chỉ, không ghi gì', async () => {
    const response = await create(valid({ address: at('an', OUTSIDE_DOMAIN) }));
    expect(response.status).toBe(400);
    expect(await errorsOf(response)).toEqual({ address: ['domain_not_allowed'] });
    await expectNothingWritten();
  });

  it('SPEC-2/AC-06 địa chỉ sai định dạng (thiếu @, hai @, local rỗng, có khoảng trắng giữa, không phải chuỗi) bị từ chối với lỗi invalid_format, không ghi gì', async () => {
    for (const address of [`an${DOMAIN}`, `${at('an')}@${DOMAIN}`, at('', DOMAIN), at('a n'), at('..an'), at('a'.repeat(65)), 42, null]) {
      const response = await create(valid({ address }));
      expect(response.status).toBe(400);
      expect(await errorsOf(response)).toEqual({ address: ['invalid_format'] });
    }
    await expectNothingWritten();
  });

  it('SPEC-2/AC-07 hub-1 enabled 10/30, mật khẩu "abc123": 400, phản hồi nêu từng luật mật khẩu bị vi phạm, không ghi gì', async () => {
    const response = await create(valid({ password: 'abc123' }));
    expect(response.status).toBe(400);
    expect(await errorsOf(response)).toEqual({ password: ['too_short', 'missing_uppercase', 'missing_special'] });
    await expectNothingWritten();
  });

  it('SPEC-2/AC-97 địa chỉ ngoài domain, tên hiển thị 101 ký tự, mật khẩu "abc123": một phản hồi nêu cùng lúc lỗi địa chỉ, lỗi tên hiển thị và từng luật mật khẩu, không ghi gì', async () => {
    const auditBefore = (await auditRows()).length;
    const response = await create(valid({ address: at('an', OUTSIDE_DOMAIN), display_name: 'a'.repeat(101), password: 'abc123' }));
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorBody;
    expect(body.code).toBe('INVALID_ACCOUNT_INPUT');
    expect(body.details?.errors).toEqual({
      address: ['domain_not_allowed'],
      display_name: ['too_long'],
      password: ['too_short', 'missing_uppercase', 'missing_special'],
    });
    await expectNothingWritten();
    expect(await auditRows()).toHaveLength(auditBefore + 1);
  });

  it('SPEC-2/AC-97 thiếu hay sai kiểu mọi trường vẫn gom thành một phản hồi 400 nêu lỗi từng trường (kể cả hub_id), không ghi gì', async () => {
    const response = await create({});
    expect(response.status).toBe(400);
    expect(await errorsOf(response)).toEqual({
      address: ['invalid_format'],
      display_name: ['empty'],
      hub_id: ['required'],
      password: validatePasswordPolicy(''),
    });
    const notUuid = await create(valid({ hub_id: 'hub-1' }));
    expect(notUuid.status).toBe(400);
    expect(await errorsOf(notUuid)).toEqual({ hub_id: ['not_found'] });
    await expectNothingWritten();
  });

  it('SPEC-2/AC-98 domain cấu hình là example.invalid, địa chỉ "  an@example.invalid  " và tên hiển thị "  An  ": tài khoản lưu địa chỉ và tên đã bỏ ký tự trắng hai đầu', async () => {
    const response = await create(valid({ address: `  ${at('an')}  `, display_name: '  An  ' }));
    expect(response.status).toBe(202);
    const { rows } = await pool.query<{ address: string; display_name: string }>('SELECT address, display_name FROM account WHERE address = $1', [at('an')]);
    expect(rows).toEqual([{ address: at('an'), display_name: 'An' }]);
  });

  it('SPEC-2/AC-99 hub-1 enabled 10/30, tên hiển thị 100 chữ é chuẩn hóa NFC nhập dạng tách dấu (200 điểm mã): tài khoản được tạo, tên lưu ở dạng NFC', async () => {
    const typed = NFD_E.repeat(100);
    expect([...typed].length).toBe(200);
    const response = await create(valid({ display_name: typed }));
    expect(response.status).toBe(202);
    const { rows } = await pool.query<{ display_name: string }>('SELECT display_name FROM account WHERE address = $1', [at('an')]);
    expect(rows[0]!.display_name).toBe(NFC_E.repeat(100));
  });

  it('DSN-1/API-31 alias gọi route bị 403 và không có phiên bị 401, không ghi gì và không lệnh nào tới Google', async () => {
    const aliasCaller = (await seedAccount(pool, { hubId })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: aliasCaller.address, password: PASSWORD }) });
    const aliasCookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    expect((await create(valid(), aliasCookie)).status).toBe(403);
    expect((await create(valid(), '')).status).toBe(401);
    expect(stub.received).toEqual([]);
    expect(stub.google.callCount()).toBe(0);
    await pool.query('DELETE FROM session WHERE account_id = $1', [aliasCaller.id]);
    await pool.query('DELETE FROM account WHERE id = $1', [aliasCaller.id]);
  });
});

describe('kiểm đầu vào tạo alias khi chưa có hiện thực cấp phát (DSN-1/API-31)', () => {
  let harness: Harness;
  let cookie: string;
  let hubId: string;

  beforeAll(async () => {
    // PLAN-3/TK-54: production đã có preparer hoãn; điều kiện "chưa có cổng cấp phát" dựng xác định bằng cách bỏ WorkspacePreparerModule.
    harness = await startHarness([], { withoutPreparer: true });
    hubId = await seedHub(harness.pool);
    const admin = (await seedAccount(harness.pool, { role: 'admin', hubId: null })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: admin.address, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  }, 240_000);
  afterAll(async () => harness?.close());

  it('DSN-1/API-31 đầu vào hợp lệ mà chưa có cổng cấp phát: 501 NOT_IMPLEMENTED, không tạo tài khoản; đầu vào sai vẫn 400', async () => {
    const send = (body: unknown) =>
      fetch(`${harness.baseUrl}/api/admin/aliases`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    const accountsBefore = Number((await harness.pool.query<{ n: string }>('SELECT count(*) AS n FROM account')).rows[0]!.n);
    const response = await send({ address: at('an'), display_name: 'An', hub_id: hubId, password: STRONG });
    expect(response.status).toBe(501);
    expect(((await response.json()) as ErrorBody).code).toBe('NOT_IMPLEMENTED');
    expect((await send({ address: at('an', OUTSIDE_DOMAIN), display_name: 'An', hub_id: hubId, password: STRONG })).status).toBe(400);
    expect(Number((await harness.pool.query<{ n: string }>('SELECT count(*) AS n FROM account')).rows[0]!.n)).toBe(accountsBefore);
  });
});

describe('kiểm đầu vào tạo login admin (DSN-1/API-32, SPEC-2/R-02)', () => {
  const validator = new CreateAccountValidator({ company: { allowed_domains: [DOMAIN] } } as never, { validate: validatePasswordPolicy });

  it('DSN-1/API-32 login admin không cần hub: đầu vào hợp lệ qua kiểm, địa chỉ và tên được chuẩn hóa như alias, mật khẩu yếu vẫn bị từ chối cùng lúc với lỗi địa chỉ', () => {
    expect(validator.validate('admin', { address: ` ${at('An.Admin')} `, display_name: ' An ', password: STRONG })).toEqual({
      ok: true,
      value: { address: at('an.admin'), displayName: 'An', password: STRONG },
    });
    expect(validator.validate('admin', { address: at('an', OUTSIDE_DOMAIN), display_name: 'An', password: 'abc123' })).toEqual({
      ok: false,
      errors: { address: ['domain_not_allowed'], password: ['too_short', 'missing_uppercase', 'missing_special'] },
    });
  });
});
