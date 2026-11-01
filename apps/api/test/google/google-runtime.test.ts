import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GOOGLE_RUNTIME_OVERRIDES } from '../../src/google/google-runtime';
import { ImpersonationDeniedError, ImpersonationGate } from '../../src/google/impersonation-gate';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { seedAccount, testAddress } from '../support/accounts';
import { BASE_CONFIG_VALUES } from '../support/base-config';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-51, DSN-1/CMP-05, DSN-1/DEC-11, DSN-1/RZ-82: AppModule thật nối Google từ cấu hình. Hạ tầng Google giả: federatedToken giả, IAM Credentials và
// điểm cuối đổi token giả bằng fetch thay thế (đi qua TokenProvider thật), Gmail giả qua HTTP thật (FakeGmail).
const PASSWORD = 'Aa1!aaaa';
const FEDERATED = 'federated-test-token';
const NOW = 1_800_000_000_000;

interface TokenCall {
  url: string;
  authorization: string | null;
  subject?: string;
}

describe('AppModule nối Google từ cấu hình (PLAN-3/TK-51)', () => {
  const fake = new FakeGmail();
  const tokenCalls: TokenCall[] = [];
  let federatedCalls = 0;
  let harness: Harness;
  let hub: MailHubFixture;

  // Thay cho IAM Credentials signJwt và oauth2 token: không ra mạng.
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const call: TokenCall = { url, authorization: headers.get('authorization') };
    if (url.includes(':signJwt')) {
      const payload = JSON.parse((JSON.parse(String(init?.body)) as { payload: string }).payload) as { sub: string };
      call.subject = payload.sub;
      tokenCalls.push(call);
      return new Response(JSON.stringify({ signedJwt: 'signed-jwt' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    tokenCalls.push(call);
    return new Response(JSON.stringify({ access_token: 'google-access-token', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  beforeAll(async () => {
    await fake.start();
    @Global()
    @Module({
      providers: [
        {
          provide: GOOGLE_RUNTIME_OVERRIDES,
          useValue: {
            federatedToken: async () => {
              federatedCalls += 1;
              return FEDERATED;
            },
            fetch: fakeFetch,
            gmailBaseUrl: fake.baseUrl,
          },
        },
      ],
      exports: [GOOGLE_RUNTIME_OVERRIDES],
    })
    class OverridesModule {}
    harness = await startHarness([OverridesModule]);
    // Harness chỉ áp 0001 tới 0005 và 0009; chỉ mục mail cần thêm 0006 và 0007 (runner không cho áp số thấp hơn số đã áp, nên chạy SQL trực tiếp).
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await harness.pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }, 240_000);

  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  }, 120_000);

  beforeEach(async () => {
    // Không TRUNCATE account (security_history chỉ thêm): hub và tài khoản mỗi test có địa chỉ riêng, chỉ dọn chỉ mục.
    await harness.pool.query('DELETE FROM alias_message_state');
    await harness.pool.query('DELETE FROM message_index');
    fake.reset();
    tokenCalls.length = 0;
    federatedCalls = 0;
    hub = await seedMailHub(harness.pool, fake);
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };

  const deliver = async (aliasId: string, id: string, threadId: string): Promise<void> => {
    deliverMail(hub.mailbox, { id, threadId, internalDate: NOW, from: testAddress('nguoi-gui'), to: [testAddress('alias')], subject: `Tieu de ${id}`, body: 'Noi dung' });
    await harness.pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, threadId, NOW]);
    await harness.pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       VALUES ($1, $2, false, false, 'active', to_timestamp($3 / 1000.0))`,
      [aliasId, id, NOW],
    );
  };

  it('PLAN-3/TK-51: GET /api/mail/threads trả dòng có tiêu đề lấy từ Gmail (hub đọc từ bảng hub, token từ federatedToken qua IAM Credentials), không phải dòng chỉ mục thô', async () => {
    const { account } = await seedMailAlias(harness.pool, hub.hubId, { password: PASSWORD });
    await deliver(account.id, 'm1', 't1');
    const cookie = await login(account.address);

    const response = await fetch(`${harness.baseUrl}/api/mail/threads?view=inbox`, { headers: { cookie } });

    expect(response.status).toBe(200);
    const { threads } = (await response.json()) as { threads: { threadId: string; subject?: string }[] };
    expect(threads.map((row) => ({ threadId: row.threadId, subject: row.subject }))).toEqual([{ threadId: 't1', subject: 'Tieu de m1' }]);
    // Gmail giả nhận access token của Google, không phải token liên kết; mạo danh đúng hub; mỗi lần lấy token mới đều đi qua federatedToken.
    expect(fake.calls.length).toBeGreaterThan(0);
    expect(fake.calls.every((call) => call.authorization === 'Bearer google-access-token' && call.user === hub.address)).toBe(true);
    expect(tokenCalls.find((call) => call.subject !== undefined)).toMatchObject({ authorization: `Bearer ${FEDERATED}`, subject: hub.address });
    expect(federatedCalls).toBe(1);
  });

  it('DSN-1/RZ-82: cổng mạo danh của ứng dụng đọc danh sách hub từ bảng hub mỗi lần xin, hub vừa thêm được duyệt, hub vừa gỡ bị từ chối, directory admin của cấu hình được duyệt', async () => {
    const gate = harness.app.get(ImpersonationGate);
    const other = testAddress('hub-moi');
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, other)).rejects.toBeInstanceOf(ImpersonationDeniedError);
    await harness.pool.query("INSERT INTO hub (address, state) VALUES ($1, 'enabled')", [other]);
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, other)).resolves.toBeUndefined();
    await harness.pool.query('DELETE FROM hub WHERE address = $1', [other]);
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, other)).rejects.toBeInstanceOf(ImpersonationDeniedError);
    await expect(gate.assertAllowed(GOOGLE_FLOW.hub, BASE_CONFIG_VALUES.directoryAdmin)).resolves.toBeUndefined();
    await expect(gate.assertAllowed(GOOGLE_FLOW.probe, BASE_CONFIG_VALUES.probeMailbox)).resolves.toBeUndefined();
  });

  it('PLAN-3/TK-51, DSN-1/API-81: POST /internal/gmail/push có trong AppModule: không có OIDC thì 401, không phải 404', async () => {
    const response = await fetch(`${harness.baseUrl}/internal/gmail/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(401);
  });

  it('PLAN-3/TK-51: phiên admin (không có hộp thư) vẫn không chạm Google', async () => {
    const { account } = await seedAccount(harness.pool, { role: 'admin', hubId: null, password: PASSWORD });
    const cookie = await login(account.address);
    await fetch(`${harness.baseUrl}/api/mail/threads?view=inbox`, { headers: { cookie } });
    expect(fake.callCount()).toBe(0);
  });
});
