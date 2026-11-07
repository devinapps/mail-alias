import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import pino from 'pino';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AddressLock } from '../../src/provisioning/address-lock';
import { runMigrations } from '../../src/db/migrate';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GoogleNotFoundError } from '../../src/google/google-errors';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_RUNTIME_OVERRIDES } from '../../src/google/google-runtime';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';
import { ReturnStepsService, type NewGoogleUser } from '../../src/mail-import/return-steps.service';
import { ReturnToMailboxService } from '../../src/mail-import/return-to-mailbox.service';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-46: chiều ngược của chuyển đổi chỉ qua DSN-1/API-86 (RZ-76); DSN-1/API-52 không còn route.
// Postgres thật, Gmail giả qua HTTP thật; Directory là stub ghi thứ tự lời gọi.
const RENAMED = testAddress('em.vo.old-20261106');

describe('chuyển đổi ngược qua API-86 (PLAN-3/TK-46)', () => {
  const gmail = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;

  beforeAll(async () => {
    await gmail.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    await runMigrations(pool);
  }, 240_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    await gmail.stop();
  });

  // SPEC-2/R-18
  it('SPEC-2/AC-86 tài khoản .old còn: thư chép vào tài khoản cũ trước, địa chỉ gỡ khỏi hub trước khi đổi tên trở lại', async () => {
    const hubId = await seedHub(pool);
    const hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    const alias = (await seedAccount(pool, { role: 'alias', hubId, address: testAddress('em.vo') })).account;
    const job = await pool.query<{ id: string }>("INSERT INTO admin_job (kind, status) VALUES ('convert', 'done') RETURNING id");
    await pool.query('INSERT INTO conversion (job_id, employee_address, renamed_address, account_id) VALUES ($1, $2, $3, $4)', [job.rows[0]!.id, alias.address, RENAMED, alias.id]);
    const hubBox = gmail.addMailbox(hubAddress, { token: `token-${hubAddress}` });
    const oldBox = gmail.addMailbox(RENAMED, { token: `token-${RENAMED}` });
    for (let n = 1; n <= 2; n += 1) {
      const message = hubBox.add(`From: khach${n}@example.invalid\r\nTo: ${alias.address}\r\nMessage-ID: <r${n}@example.invalid>\r\nSubject: Thu ${n}\r\n\r\nx\r\n`, ['INBOX']);
      await pool.query(
        "INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, false, false, 'active', now())",
        [alias.id, message.id],
      );
    }

    const gate = new ImpersonationGate({
      logger: pino({ level: 'silent' }),
      hubAddresses: () => [hubAddress],
      directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin,
      probeMailboxes: [],
      linkedMailboxes: [],
    });
    const tokens = { getToken: async (request: { subject: string }) => `token-${request.subject}` } as unknown as TokenProvider;
    const client = new GmailMailClient(new GoogleAuthService(gate, tokens), { baseUrl: gmail.baseUrl });
    const calls: string[] = [];
    let oldExists = true;
    let groupExists = true;
    let copiedAtRemove = -1;
    const notFound = () => new GoogleNotFoundError({ status: 404, reason: 'notFound' });
    const directory = {
      getUser: async (_flow: string, key: string) => {
        if (key === RENAMED && oldExists) return { id: 'u1', primaryEmail: RENAMED } as never;
        if (key === alias.address && !oldExists) return { id: 'u1', primaryEmail: alias.address } as never;
        throw notFound();
      },
      getGroup: async (_flow: string, key: string) => {
        if (!groupExists) throw notFound();
        return { id: 'g1', email: key } as never;
      },
      deleteGroup: async (_flow: string, key: string) => {
        copiedAtRemove = oldBox.messages().length;
        calls.push(`deleteGroup ${key}`);
        groupExists = false;
      },
      updateUserPrimaryEmail: async (_flow: string, key: string, primaryEmail: string) => {
        calls.push(`rename ${key} -> ${primaryEmail}`);
        oldExists = false;
        const box = gmail.addMailbox(primaryEmail, { token: `token-${primaryEmail}` });
        for (const m of oldBox.messages()) box.add(m.raw, m.labelIds);
        return { id: 'u1', primaryEmail } as never;
      },
    };
    const creator = { insertUser: async (_flow: string, user: NewGoogleUser) => void calls.push(`insertUser ${user.primaryEmail}`) };
    let tick = Date.UTC(2026, 10, 7);
    const steps = new ReturnStepsService(pool, directory, creator, { clock: { now: () => (tick += 1000), sleep: async () => {} } });
    const service = new ReturnToMailboxService(pool, client, directory, gate, new AddressLock(pool), { sleep: async () => {}, steps });

    const runId = await service.start(alias.id);

    expect(copiedAtRemove).toBe(2);
    expect(calls).toEqual([`deleteGroup ${alias.address}`, `rename ${RENAMED} -> ${alias.address}`]);
    expect(gmail.mailbox(alias.address).messages()).toHaveLength(2);
    expect((await steps.status(alias.id, runId)).steps.map((s) => s.step)).toEqual(['copied', 'alias_removed', 'renamed', 'caught_up']);
  });
});

describe('DSN-1/API-52 không còn route (PLAN-3/TK-46)', () => {
  let harness: Harness;
  beforeAll(async () => {
    @Global()
    @Module({
      providers: [{ provide: GOOGLE_RUNTIME_OVERRIDES, useValue: { federatedToken: async () => 'federated', fetch: async () => new Response('{}', { status: 500 }) } }],
      exports: [GOOGLE_RUNTIME_OVERRIDES],
    })
    class OverridesModule {}
    harness = await startHarness([OverridesModule]);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
  });

  it('DSN-1/API-52 POST /api/admin/conversions/to-mailbox trả 404', async () => {
    const admin = await seedAccount(harness.pool, { role: 'admin', hubId: null });
    const json = { 'content-type': 'application/json' };
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ address: admin.account.address, password: admin.password }) });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    const response = await fetch(`${harness.baseUrl}/api/admin/conversions/to-mailbox`, { method: 'POST', headers: { cookie, ...json }, body: '{}' });
    expect(response.status).toBe(404);
  });
});
