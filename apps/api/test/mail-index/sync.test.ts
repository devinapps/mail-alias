import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { HistoryProcessor } from '../../src/mail-index/history-processor';
import { MailIndexRepository } from '../../src/mail-index/mail-index.repository';
import { MailSyncJob } from '../../src/mail-index/mail-sync.job';
import { StateWriter } from '../../src/mail-index/state-writer';
import { SyncService } from '../../src/mail-index/sync.service';
import { type GmailWatchApi, HttpGmailWatchApi, WATCH_RENEW_BEFORE_MS, WatchService } from '../../src/mail-index/watch.service';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-08, DSN-1/CMP-07, DSN-1/RSK-02: đồng bộ bù theo historyId và users.watch, trên PostgreSQL thật và máy chủ Gmail giả của TK-01.
const OUTSIDE = testAddress('outside');
const TOPIC = 'projects/p/topics/gmail-push';
const NOW = new Date('2026-03-10T08:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

interface CursorRow {
  hub_id: string;
  history_id: string;
  watch_expires_at: Date | null;
}

describe('đồng bộ bù và Gmail push (PLAN-4/TK-08)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let client: GmailMailClient;
  let processor: HistoryProcessor;
  let sync: SyncService;
  let hub: MailHubFixture;
  let a: { id: string; address: string };
  let profile: GmailWatchApi & { watch: ReturnType<typeof vi.fn>; getProfile: ReturnType<typeof vi.fn> };

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'sync-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    await fake.stop();
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE mail_sync_cursor, alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
    fake.reset();
    // Mỗi hộp thư một token riêng để `me` phân giải đúng khi có nhiều hub.
    client = new GmailMailClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter(), async () => {});
    // Gmail giả chưa có users.getProfile và users.watch: cổng này trả mốc hiện tại của hộp thư giả.
    profile = {
      getProfile: vi.fn(async (ref: { mailbox: string }) => ({ historyId: fake.mailbox(ref.mailbox).historyId })),
      watch: vi.fn(async () => ({ historyId: '1', expiration: new Date(NOW.getTime() + 7 * DAY) })),
    };
    sync = new SyncService(pool, client, processor, profile);
    hub = await addHub();
    a = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account;
  });

  async function addHub(fields: Record<string, unknown> = {}): Promise<MailHubFixture> {
    const created = await seedMailHub(pool, fake, fields);
    created.mailbox = fake.addMailbox(created.address, { token: `token-${created.address}` });
    return created;
  }

  const ref = (fixture: MailHubFixture = hub) => ({ id: fixture.hubId, address: fixture.address });

  const cursorOf = async (fixture: MailHubFixture = hub): Promise<CursorRow | undefined> =>
    (await pool.query<CursorRow>('SELECT hub_id, history_id::text AS history_id, watch_expires_at FROM mail_sync_cursor WHERE hub_id = $1', [fixture.hubId])).rows[0];

  const statesOf = async (aliasId: string) =>
    (await pool.query<{ gmail_message_id: string; read: boolean; view: string }>('SELECT gmail_message_id, read, view FROM alias_message_state WHERE alias_id = $1 ORDER BY gmail_message_id', [aliasId])).rows;

  const indexedIds = async (fixture: MailHubFixture = hub): Promise<string[]> =>
    (await pool.query<{ id: string }>('SELECT id FROM message_index WHERE hub_id = $1 ORDER BY id', [fixture.hubId])).rows.map((row) => row.id);

  it('DSN-1/RSK-02: hub chưa có mốc history được dựng chỉ mục toàn hub (cả Spam) và lưu historyId của hộp thư', async () => {
    const inbox = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    const spam = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['SPAM', 'UNREAD'] });

    expect(await sync.syncHub(ref())).toBe('initial');

    expect(await indexedIds()).toEqual([inbox.id, spam.id].sort());
    expect(new Map((await statesOf(a.id)).map((row) => [row.gmail_message_id, row.view]))).toEqual(
      new Map([
        [inbox.id, 'active'],
        [spam.id, 'spam'],
      ]),
    );
    expect(BigInt((await cursorOf())!.history_id)).toBe(BigInt(hub.mailbox.historyId));
  });

  it('DSN-1/RSK-02: phần tử batch bị Gmail trả 429 rồi 503 (giới hạn tốc độ, lỗi tạm) thì được thử lại; dựng chỉ mục toàn hub vẫn xong và lưu mốc', async () => {
    const first = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    const second = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    const third = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    fake.failNext('messages.get', { status: 429, retryAfterSeconds: 1 }, { status: 503 });

    expect(await sync.syncHub(ref())).toBe('initial');

    expect(await indexedIds()).toEqual([first.id, second.id, third.id].sort());
    expect((await statesOf(a.id)).map((row) => row.gmail_message_id).sort()).toEqual([first.id, second.id, third.id].sort());
    expect(BigInt((await cursorOf())!.history_id)).toBe(BigInt(hub.mailbox.historyId));
  });

  it('DSN-1/RSK-02: phần tử batch vẫn lỗi tạm sau mọi lần thử thì lượt đồng bộ lỗi và mốc chưa được lưu', async () => {
    deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    fake.failNext('messages.get', ...Array.from({ length: 20 }, () => ({ status: 429 })));

    await expect(sync.syncHub(ref())).rejects.toMatchObject({ status: 429 });
    expect(await cursorOf()).toBeUndefined();
  });

  it('DSN-1/RSK-02: push bị mất được bù: lượt đồng bộ định kỳ lấy thư tới mà không có push và đẩy mốc lên', async () => {
    await sync.syncHub(ref());
    const before = BigInt((await cursorOf())!.history_id);
    const missed = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });

    expect(await sync.syncHub(ref())).toBe('incremental');

    expect(await indexedIds()).toEqual([missed.id]);
    expect((await statesOf(a.id)).map((row) => row.gmail_message_id)).toEqual([missed.id]);
    const after = BigInt((await cursorOf())!.history_id);
    expect(after > before).toBe(true);
    expect(after).toBe(BigInt(hub.mailbox.historyId));
  });

  it('DSN-1/API-81: push được nhận ngay, history xử lý nền rồi lưu historyId theo hub', async () => {
    await sync.syncHub(ref());
    const incoming = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    // Giữ việc nền lại để chứng minh handlePush không chờ nó.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const original = processor.processHistory.bind(processor);
    vi.spyOn(processor, 'processHistory').mockImplementation(async (...args) => {
      await gate;
      return original(...args);
    });

    const returned = sync.handlePush(hub.address, hub.mailbox.historyId);

    expect(returned).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await indexedIds()).toEqual([]);
    release();
    await sync.idle();
    expect(await indexedIds()).toEqual([incoming.id]);
    expect(BigInt((await cursorOf())!.history_id)).toBe(BigInt(hub.mailbox.historyId));
  });

  it('DSN-1/API-81: historyId của push so bằng số (BigInt), không so chuỗi: cũ hơn mốc thì bỏ qua, mới hơn thì xử lý', async () => {
    await pool.query('INSERT INTO mail_sync_cursor (hub_id, history_id) VALUES ($1, $2)', [hub.hubId, '9999999999']);

    // "10000000000" nhỏ hơn "9999999999" theo chuỗi nhưng lớn hơn theo số.
    sync.handlePush(hub.address, '10000000000');
    await sync.idle();
    expect(fake.callCount('history.list')).toBe(1);
    expect(BigInt((await cursorOf())!.history_id)).toBe(BigInt(hub.mailbox.historyId) > 9999999999n ? BigInt(hub.mailbox.historyId) : 9999999999n);

    // "999" lớn hơn "1000" theo chuỗi nhưng nhỏ hơn theo số.
    await pool.query('UPDATE mail_sync_cursor SET history_id = 1000 WHERE hub_id = $1', [hub.hubId]);
    sync.handlePush(hub.address, '999');
    await sync.idle();
    expect(fake.callCount('history.list')).toBe(1);
  });

  it('DSN-1/API-81: push của địa chỉ không thuộc hub nào hoặc hub đã tắt bị bỏ qua, không gọi Gmail', async () => {
    const disabled = await addHub({ state: 'disabled' });
    await pool.query('INSERT INTO mail_sync_cursor (hub_id, history_id) VALUES ($1, $2)', [disabled.hubId, '1']);

    sync.handlePush(testAddress('khong-phai-hub'), '5000');
    sync.handlePush(disabled.address, '5000');
    await sync.idle();

    expect(fake.callCount()).toBe(0);
    expect(BigInt((await cursorOf(disabled))!.history_id)).toBe(1n);
  });

  it('DSN-1/API-81: lỗi khi xử lý nền không bung ra ngoài và để mốc nguyên chỗ cũ', async () => {
    await sync.syncHub(ref());
    const before = (await cursorOf())!.history_id;
    deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    fake.failNext('history.list', { status: 503 });

    sync.handlePush(hub.address, hub.mailbox.historyId);
    await expect(sync.idle()).resolves.toBeUndefined();

    expect((await cursorOf())!.history_id).toBe(before);
    expect(await indexedIds()).toEqual([]);
  });

  it('DSN-1/RSK-02: lỗi history khác 404 không kéo theo đồng bộ lại toàn hub', async () => {
    await sync.syncHub(ref());
    deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    fake.failNext('history.list', { status: 503 });
    const listsBefore = fake.callCount('messages.list');

    await expect(sync.syncHub(ref())).rejects.toMatchObject({ status: 503 });

    expect(fake.callCount('messages.list')).toBe(listsBefore);
  });

  it('DSN-1/RSK-02: historyId hết hạn dựng lại chỉ mục toàn hub, thư thiếu được bù và trạng thái đọc được giữ', async () => {
    const seen = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    await sync.syncHub(ref());
    await pool.query('UPDATE alias_message_state SET read = true WHERE alias_id = $1 AND gmail_message_id = $2', [a.id, seen.id]);
    // Thư tới khi push mất, rồi Gmail bỏ history cũ.
    const missed = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    const spam = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['SPAM', 'UNREAD'] });
    hub.mailbox.truncateHistory();

    expect(await sync.syncHub(ref())).toBe('resync');

    expect(await indexedIds()).toEqual([seen.id, missed.id, spam.id].sort());
    const states = new Map((await statesOf(a.id)).map((row) => [row.gmail_message_id, row]));
    // Không xóa alias_message_state: thư đã đọc vẫn đã đọc.
    expect(states.get(seen.id)).toMatchObject({ read: true, view: 'active' });
    expect(states.get(missed.id)).toMatchObject({ read: false, view: 'active' });
    expect(states.get(spam.id)).toMatchObject({ view: 'spam' });
    expect(states.size).toBe(3);
    // Mốc mới là historyId của hộp thư lúc đồng bộ lại, và lần sau đi bằng history bình thường.
    expect(BigInt((await cursorOf())!.history_id)).toBe(BigInt(hub.mailbox.historyId));
    expect(await sync.syncHub(ref())).toBe('incremental');
  });

  it('DSN-1/RSK-02: resync sau khi thư đã có trạng thái bị gắn SPAM thì gỡ SPAM, trạng thái đọc giữ nguyên', async () => {
    const seen = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    await sync.syncHub(ref());
    await pool.query('UPDATE alias_message_state SET read = true WHERE alias_id = $1 AND gmail_message_id = $2', [a.id, seen.id]);
    const before = await statesOf(a.id);
    hub.mailbox.changeLabels(seen.id, ['SPAM'], []);
    hub.mailbox.truncateHistory();

    expect(await sync.syncHub(ref())).toBe('resync');

    expect(hub.mailbox.message(seen.id)!.labelIds).not.toContain('SPAM');
    expect(await statesOf(a.id)).toEqual(before);
    expect(before[0]).toMatchObject({ read: true, view: 'active' });
  });

  it('DSN-1/RSK-02: dựng chỉ mục lần đầu không gỡ SPAM của thư chưa có trạng thái', async () => {
    const spam = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['SPAM', 'UNREAD'] });

    expect(await sync.syncHub(ref())).toBe('initial');

    expect(hub.mailbox.message(spam.id)!.labelIds).toContain('SPAM');
    expect(await statesOf(a.id)).toMatchObject([{ view: 'spam' }]);
  });

  describe('users.watch', () => {
    const watcher = (topicName: string | null = TOPIC, now: Date = NOW) =>
      new WatchService(pool, profile, topicName === null ? {} : { topicName }, { now: () => now });

    it('DSN-1/CMP-07: hub chưa đăng ký watch thì gọi users.watch và lưu thời hạn do Google trả', async () => {
      await sync.syncHub(ref());
      const expiration = new Date(NOW.getTime() + 7 * DAY);
      profile.watch.mockResolvedValueOnce({ historyId: '1', expiration });

      expect(await watcher().renewIfDue(ref())).toBe('renewed');

      expect(profile.watch).toHaveBeenCalledWith({ flow: 'hub', mailbox: hub.address }, { topicName: TOPIC });
      expect((await cursorOf())!.watch_expires_at).toEqual(expiration);
    });

    it('DSN-1/CMP-07: watch còn hạn xa hơn ngưỡng gia hạn thì không gọi lại, gần hạn thì gia hạn', async () => {
      await sync.syncHub(ref());
      await pool.query('UPDATE mail_sync_cursor SET watch_expires_at = $2 WHERE hub_id = $1', [hub.hubId, new Date(NOW.getTime() + WATCH_RENEW_BEFORE_MS + 60_000)]);
      expect(await watcher().renewIfDue(ref())).toBe('not_due');
      expect(profile.watch).not.toHaveBeenCalled();

      await pool.query('UPDATE mail_sync_cursor SET watch_expires_at = $2 WHERE hub_id = $1', [hub.hubId, new Date(NOW.getTime() + WATCH_RENEW_BEFORE_MS - 60_000)]);
      expect(await watcher().renewIfDue(ref())).toBe('renewed');
      expect(profile.watch).toHaveBeenCalledTimes(1);

      await pool.query('UPDATE mail_sync_cursor SET watch_expires_at = $2 WHERE hub_id = $1', [hub.hubId, new Date(NOW.getTime() - DAY)]);
      expect(await watcher().renewIfDue(ref())).toBe('renewed');
    });

    it('DSN-1/CMP-07: gia hạn watch không đổi mốc historyId đã lưu (thư trước mốc của watch không bị bỏ sót)', async () => {
      await sync.syncHub(ref());
      const before = (await cursorOf())!.history_id;
      profile.watch.mockResolvedValueOnce({ historyId: '99999999999', expiration: new Date(NOW.getTime() + 7 * DAY) });

      await watcher().renewIfDue(ref());

      expect((await cursorOf())!.history_id).toBe(before);
    });

    it('DSN-1/CMP-07: chưa cấu hình topic thì không gọi users.watch', async () => {
      await sync.syncHub(ref());

      expect(await watcher(null).renewIfDue(ref())).toBe('no_topic');

      expect(profile.watch).not.toHaveBeenCalled();
      expect((await cursorOf())!.watch_expires_at).toBeNull();
    });

    it('DSN-1/CMP-07: hub chưa có mốc history thì từ chối đăng ký watch (phải đồng bộ toàn hub trước)', async () => {
      await expect(watcher().renewIfDue(ref())).rejects.toThrow();

      expect(profile.watch).not.toHaveBeenCalled();
    });

    it('DSN-1/CMP-07: lời gọi HTTP users.getProfile và users.watch dùng token của hub qua cổng mạo danh', async () => {
      const requests: { url: string; method: string; body: string | undefined; authorization: string | undefined }[] = [];
      const doFetch = vi.fn(async (url: string, init: RequestInit) => {
        requests.push({
          url,
          method: init.method ?? 'GET',
          body: init.body as string | undefined,
          authorization: (init.headers as Record<string, string>).authorization,
        });
        return new Response(JSON.stringify(url.endsWith('/watch') ? { historyId: '1234', expiration: String(NOW.getTime() + 7 * DAY) } : { emailAddress: hub.address, historyId: '777' }), {
          status: 200,
        });
      });
      const tokens = vi.fn(async () => 'token-abc');
      const api = new HttpGmailWatchApi({ getAccessToken: tokens }, { baseUrl: 'https://gmail.example.invalid', fetch: doFetch as unknown as typeof fetch });
      const mailbox = { flow: 'hub' as const, mailbox: hub.address };

      expect(await api.getProfile(mailbox)).toEqual({ historyId: '777' });
      expect(await api.watch(mailbox, { topicName: TOPIC })).toEqual({ historyId: '1234', expiration: new Date(NOW.getTime() + 7 * DAY) });

      expect(requests.map(({ url, method }) => [method, url])).toEqual([
        ['GET', 'https://gmail.example.invalid/gmail/v1/users/me/profile'],
        ['POST', 'https://gmail.example.invalid/gmail/v1/users/me/watch'],
      ]);
      expect(JSON.parse(requests[1]!.body!)).toEqual({ topicName: TOPIC });
      expect(requests.map((request) => request.authorization)).toEqual(['Bearer token-abc', 'Bearer token-abc']);
      expect(tokens).toHaveBeenCalledWith(expect.objectContaining({ flow: 'hub', mailbox: hub.address }));
    });
  });

  describe('job mail-sync', () => {
    const job = () => new MailSyncJob(sync, new WatchService(pool, profile, { topicName: TOPIC }, { now: () => NOW }));
    const context = { job: 'mail-sync', scheduledFor: NOW, logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never };

    it('DSN-1/RSK-02: job chạy theo lịch tính theo UTC, có chạy bù lúc khởi động', () => {
      const definition = job();

      expect(definition.name).toBe('mail-sync');
      expect(definition.schedule.split(' ')[1]).toBe('*');
      expect(definition.catchUp).toBe(true);
    });

    it('DSN-1/RSK-02: job đồng bộ mọi hub đang bật (bỏ hub tắt) và đăng ký watch cho từng hub', async () => {
      const second = await addHub();
      const off = await addHub({ state: 'disabled' });
      const first = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
      deliverMail(off.mailbox, { from: OUTSIDE, to: [a.address] });

      await job().run(context);

      expect(await indexedIds()).toEqual([first.id]);
      expect(await cursorOf(second)).toBeDefined();
      expect(await cursorOf(off)).toBeUndefined();
      expect(profile.watch).toHaveBeenCalledTimes(2);
    });

    it('DSN-1/RSK-02: sync lỗi vẫn gia hạn watch của hub đó, job vẫn báo lỗi', async () => {
      await sync.syncHub(ref());
      deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
      fake.failNext('history.list', { status: 503 });
      expect((await cursorOf())!.watch_expires_at).toBeNull();

      await expect(job().run(context)).rejects.toThrow('1 hub lỗi');

      expect(profile.watch).toHaveBeenCalledTimes(1);
      expect((await cursorOf())!.watch_expires_at).not.toBeNull();
    });

    it('DSN-1/RSK-02: một hub lỗi không chặn hub khác, job báo lỗi sau khi đã thử hết', async () => {
      const second = await addHub();
      const alias2 = (await seedMailAlias(pool, second.hubId, { address: testAddress('alias-b') })).account;
      await job().run(context);
      const mail1 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
      const mail2 = deliverMail(second.mailbox, { from: OUTSIDE, to: [alias2.address] });
      fake.failNext('history.list', { status: 503 });

      await expect(job().run(context)).rejects.toThrow();

      const indexed = [...(await indexedIds()), ...(await indexedIds(second))];
      expect(indexed).toHaveLength(1);
      expect([mail1.id, mail2.id]).toContain(indexed[0]);
    });
  });

  it('DSN-1/RSK-02: hai lượt đồng bộ cùng hub không chạy chồng nhau', async () => {
    await sync.syncHub(ref());
    deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    let running = 0;
    let peak = 0;
    const original = processor.processHistory.bind(processor);
    vi.spyOn(processor, 'processHistory').mockImplementation(async (...args) => {
      running += 1;
      peak = Math.max(peak, running);
      try {
        return await original(...args);
      } finally {
        running -= 1;
      }
    });

    await Promise.all([sync.syncHub(ref()), sync.syncHub(ref())]);

    expect(peak).toBe(1);
  });

  it('DSN-1/API-81: địa chỉ hub trong push so không phân biệt hoa thường', async () => {
    await sync.syncHub(ref());
    const incoming = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });

    sync.handlePush(hub.address.toUpperCase(), hub.mailbox.historyId);
    await sync.idle();

    expect(await indexedIds()).toEqual([incoming.id]);
  });
});
