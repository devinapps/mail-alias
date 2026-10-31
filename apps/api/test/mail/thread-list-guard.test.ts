import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { MailModule } from '../../src/mail/mail.module';
import { THREAD_LIST_SOURCE, type ThreadListQuery, type ThreadPage } from '../../src/mail/thread-list.service';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { seedAccount } from '../support/accounts';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-09, DSN-1/API-60, DSN-1/RZ-47: khung endpoint danh sách. Nguồn danh sách thật là TK-10 và TK-11; ở đây nguồn thử đi tới máy chủ Gmail giả
// bằng client thật, để "0 lời gọi tới Google" đo ở phía máy chủ giả.
const PASSWORD = 'Aa1!aaaa';
const NAMED_VIEWS = ['inbox', 'sent', 'spam', 'trash', 'imported'] as const;

describe('GET /api/mail/threads: alias từ phiên, view theo enum, địa chỉ rỗng (PLAN-4/TK-09)', () => {
  const fake = new FakeGmail();
  const queries: ThreadListQuery[] = [];
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;

  beforeAll(async () => {
    await fake.start();
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    const source = {
      async page(query: ThreadListQuery): Promise<ThreadPage> {
        queries.push(query);
        await client.listMessages({ flow: GOOGLE_FLOW.hub, mailbox: hub.address }, { labelIds: ['INBOX'], maxResults: 20 });
        return { threads: [], nextCursor: null };
      },
    };
    harness = await startHarness([MailModule.register({ providers: [{ provide: THREAD_LIST_SOURCE, useValue: source }] })]);
    pool = harness.pool;
    hub = await seedMailHub(pool, fake);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(() => {
    fake.reset();
    fake.addMailbox(hub.address);
    queries.length = 0;
  });

  const login = async (role: 'alias' | 'admin') => {
    const { account } =
      role === 'alias'
        ? await seedMailAlias(pool, hub.hubId, { password: PASSWORD })
        : await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { account, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };
  const threads = (cookie: string, search: string) => fetch(`${harness.baseUrl}/api/mail/threads${search}`, { headers: { cookie } });
  const body = async (response: Response) => (await response.json()) as { code: string; threads?: unknown[]; details?: { reason?: string } };

  it('SPEC-3/AC-06 alias A gọi danh sách với view "DRAFT" rồi "abc": cả hai bị từ chối 400, không thư nào được trả và không lời gọi tới Google', async () => {
    const { cookie } = await login('alias');
    for (const view of ['DRAFT', 'abc']) {
      const response = await threads(cookie, `?view=${view}`);
      expect(response.status, view).toBe(400);
      const result = await body(response);
      expect(result.code, view).toBe('BAD_REQUEST');
      expect(result.threads, view).toBeUndefined();
    }
    expect(queries).toHaveLength(0);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-3/AC-06 tên label Gmail, chữ hoa của view, view rỗng, view thiếu, view lặp và view dạng mảng cũng bị từ chối 400', async () => {
    const { cookie } = await login('alias');
    for (const search of ['?view=INBOX', '?view=Inbox', '?view=SPAM', '?view=STARRED', '?view=CATEGORY_PROMOTIONS', '?view=', '', '?view=inbox&view=sent', '?view[]=inbox', '?view[x]=inbox']) {
      const response = await threads(cookie, search);
      expect(response.status, search).toBe(400);
      expect((await body(response)).code, search).toBe('BAD_REQUEST');
    }
    expect(queries).toHaveLength(0);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-3/R-03 mỗi trong năm view hợp lệ được nhận, và truy vấn dựng từ địa chỉ của phiên cộng đúng view đó', async () => {
    const { account, cookie } = await login('alias');
    for (const view of NAMED_VIEWS) {
      const response = await threads(cookie, `?view=${view}`);
      expect(response.status, view).toBe(200);
      expect(await body(response)).toMatchObject({ threads: [], nextCursor: null });
    }
    expect(queries.map((query) => query.view)).toEqual([...NAMED_VIEWS]);
    for (const query of queries) {
      expect(query.aliasId).toBe(account.id);
      expect(query.alias).toBe(account.address);
    }
    expect(queries[0]!.cursor).toBeUndefined();
    await threads(cookie, '?view=inbox&cursor=opaque-token');
    expect(queries.at(-1)!.cursor).toBe('opaque-token');
  });

  it('SPEC-3/R-03 địa chỉ, id alias hay label do trình duyệt gửi trong query bị từ chối 400; không bao giờ đổi alias của truy vấn', async () => {
    const { cookie } = await login('alias');
    const other = await seedMailAlias(pool, hub.hubId);
    for (const search of [`?view=inbox&alias=${encodeURIComponent(other.account.address)}`, `?view=inbox&aliasId=${other.account.id}`, '?view=inbox&label=SPAM', '?view=inbox&folder=INBOX']) {
      expect((await threads(cookie, search)).status, search).toBe(400);
    }
    expect(queries).toHaveLength(0);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-3/AC-08 phiên có địa chỉ alias rỗng và phiên khác có địa chỉ "   " đều thất bại 500 khi yêu cầu Inbox, với 0 lời gọi tới Gmail giả', async () => {
    const empty = await login('alias');
    const blank = await login('alias');
    // Ràng buộc chuẩn hóa của bảng account chặn địa chỉ chỉ có ký tự trắng; chỉ test này gỡ nó, để phiên có địa chỉ như AC nêu.
    await pool.query('ALTER TABLE account DROP CONSTRAINT account_address_normalized_check');
    await pool.query('UPDATE account SET address = $2 WHERE id = $1', [empty.account.id, '']);
    await pool.query('UPDATE account SET address = $2 WHERE id = $1', [blank.account.id, '   ']);
    for (const session of [empty, blank]) {
      const response = await threads(session.cookie, '?view=inbox');
      expect(response.status).toBe(500);
      const result = await body(response);
      expect(result.code).toBe('INTERNAL_ERROR');
      expect(result.threads).toBeUndefined();
    }
    expect(queries).toHaveLength(0);
    expect(fake.callCount()).toBe(0);
    // Đối chứng: cùng đường đi với địa chỉ hợp lệ thì có đúng một lời gọi tới Gmail giả mỗi yêu cầu.
    const ok = await login('alias');
    expect((await threads(ok.cookie, '?view=inbox')).status).toBe(200);
    expect(fake.callCount()).toBe(1);
  });

  it('SPEC-3/R-29 phiên admin bị từ chối 403 với lý do admin không có hộp thư, không truy vấn nào được dựng và không lời gọi tới Google', async () => {
    const { cookie } = await login('admin');
    const response = await threads(cookie, '?view=inbox');
    expect(response.status).toBe(403);
    const result = await body(response);
    expect(result.code).toBe('FORBIDDEN');
    expect(result.details?.reason).toBe('admin_has_no_mailbox');
    expect(queries).toHaveLength(0);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-1/R-06 không có phiên thì 401 trước mọi kiểm tra view', async () => {
    const response = await fetch(`${harness.baseUrl}/api/mail/threads?view=abc`);
    expect(response.status).toBe(401);
    expect(queries).toHaveLength(0);
  });
});
