import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { AttachmentLinkService } from '../../src/mail/attachment-list';
import { ComposePrefillService } from '../../src/mail/compose-prefill';
import { SendService } from '../../src/mail/send.service';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { ThreadDetailService } from '../../src/mail/thread-detail.service';
import { ThreadMetadataService } from '../../src/mail/thread-metadata.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { discoverRoutes } from '../support/routes';
import { CATEGORIES, type Category, type HttpRequest, type IsolationContext, type ObjectKind, type Person } from './registry';

vi.setConfig({ testTimeout: 180_000 });

// PLAN-5/TK-36, DSN-1/RZ-90, SPEC-4/R-14: một bộ khẳng định chạy cho MỌI loại đối tượng trong sổ đăng ký. Alias A (hub H1) gọi đối tượng của B (cùng hub H1)
// và của D (hub H2): mọi phản hồi phải cùng status và body với id không tồn tại và với id sai định dạng, không bao giờ 403, không đổi trạng thái,
// không lệnh ghi tới Google. Loại cấp hub không alias nào thấy được: 404 cho mọi alias.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
// Route không nhắm id của đối tượng nào (alias lấy từ phiên) hoặc nhắm token ký đã có ca riêng ở mail-isolation.test.ts.
const NOT_ID_TARGETED = ['GET /api/mail/threads', 'GET /api/mail/search', 'POST /api/mail/send', 'POST /api/mail/uploads', 'POST /api/mail/drafts', 'POST /api/mail/undo/:undoToken'];
const SCANNED_PREFIXES = ['/api/mail', '/api/files', '/api/drive'];

interface Reply {
  status: number;
  contentType: string | null;
  body: string;
}

// Cùng nội dung: mã tham chiếu ngẫu nhiên của SPEC-4/R-17 là phần duy nhất được khác nhau; phản hồi không có thân (204, HEAD) so status và loại nội dung.
const normalized = (reply: Reply): unknown => {
  if (reply.body === '') return { status: reply.status, contentType: reply.contentType };
  const parsed = JSON.parse(reply.body) as Record<string, unknown>;
  return {
    status: reply.status,
    contentType: reply.contentType,
    code: parsed.code,
    message: String(parsed.message).replace(String(parsed.referenceId), '<ref>'),
    details: parsed.details,
    keys: Object.keys(parsed).sort(),
  };
};

const routeMatches = (template: string, method: string, path: string): boolean => {
  const [routeMethod, routePath] = template.split(' ') as [string, string];
  return routeMethod === method && new RegExp(`^${routePath.replace(/:[^/]+/g, '[^/]+')}$`).test(path.split('?')[0]!);
};

export function defineIsolationSuite(kinds: readonly ObjectKind[]): void {
  describe('cô lập alias theo sổ đăng ký loại đối tượng (PLAN-5/TK-36)', () => {
    const fake = new FakeGmail();
    const tempDir = mkdtempSync(join(tmpdir(), 'isolation-'));
    let harness: Harness;
    let pool: Pool;
    let h1: MailHubFixture;
    let h2: MailHubFixture;
    let a: Person;
    let b: Person;
    let d: Person;
    let sequence = 0;
    let context: IsolationContext;

    beforeAll(async () => {
      await fake.start();
      harness = await startHarness([], { tempDir });
      pool = harness.pool;
      for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql'].includes(name))) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
      const client = new GmailMailClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
      for (const service of [ComposePrefillService, ThreadActionsService, AttachmentLinkService, ThreadDetailService, SendService, ThreadMetadataService]) (harness.app.get(service) as unknown as { client: GmailMailClient }).client = client;
    }, 240_000);
    afterAll(async () => {
      await harness?.close();
      await fake.stop();
      rmSync(tempDir, { recursive: true, force: true });
    });

    const login = async (hubId: string, label: string): Promise<Person> => {
      const { account } = await seedMailAlias(pool, hubId, { address: testAddress(`${label}-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
      const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address: account.address, password: PASSWORD }),
      });
      expect(response.status).toBe(200);
      return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
    };
    const call = async (who: Person, request: HttpRequest): Promise<Reply> => {
      const { method, path, body, headers = {} } = request;
      const response = await fetch(`${harness.baseUrl}${path}`, {
        method,
        headers: { cookie: who.cookie, ...(body === undefined || 'content-type' in headers ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      });
      return { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
    };

    // Hai hub cùng một máy chủ Gmail giả: `me` đi theo token của hộp thư nên mỗi hộp thư có token riêng (khớp getAccessToken ở beforeAll).
    const hubWithToken = async (): Promise<MailHubFixture> => {
      const hub = await seedMailHub(pool, fake);
      return { ...hub, mailbox: fake.addMailbox(hub.address, { token: `token-${hub.address}` }) };
    };

    beforeEach(async () => {
      fake.reset();
      await pool.query('TRUNCATE alias_message_state, message_index, staged_file');
      h1 = await hubWithToken();
      h2 = await hubWithToken();
      a = await login(h1.hubId, 'alias-a');
      b = await login(h1.hubId, 'alias-b');
      d = await login(h2.hubId, 'alias-d');
      context = {
        pool,
        fake,
        hubs: { h1, h2 },
        call,
        seedMail: async ({ hub, id, owner, raw }) => {
          const thread = `t-${id}`;
          if (raw === undefined) deliverMail(hub.mailbox, { id, threadId: thread, from: testAddress('nguoi-gui'), to: [hub.address], internalDate: NOW });
          else hub.mailbox.deliver({ raw, id, threadId: thread, internalDate: NOW });
          await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, thread, NOW]);
          await pool.query(
            `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
             VALUES ($1, $2, false, false, 'active', NULL, to_timestamp($3 / 1000.0))`,
            [owner.id, id, NOW],
          );
          return { message: id, thread };
        },
      };
    });

    const mutatingCalls = (): number => fake.calls.filter((entry) => entry.operation.includes('modify') || entry.operation.includes('send') || entry.operation.includes('import')).length;
    const aliasKinds = (): ObjectKind[] => kinds.filter((kind) => kind.scope === 'alias');

    // Với một loại và một chủ sở hữu: chính chủ gọi các thao tác `control` được; A gọi các thao tác thuộc `categories` với id của chủ, id không tồn tại và id sai định dạng.
    async function probe(kind: ObjectKind, owner: Person, hub: MailHubFixture, categories: readonly Category[]): Promise<void> {
      const id = await kind.create!(context, owner, hub);
      const operations = kind.operations.filter((operation) => categories.includes(operation.category));
      for (const operation of operations.filter((entry) => entry.control)) {
        const own = await call(owner, operation.request(id));
        expect(own.status, `${kind.name}: chính chủ ${operation.name} phải thành công (đường dẫn thật)`).toBeLessThan(400);
      }
      const before = await kind.snapshot?.(pool);
      const writes = mutatingCalls();
      for (const operation of operations) {
        const label = `${kind.name} / ${operation.name} / chủ ở hub ${owner === b ? 'cùng' : 'khác'}`;
        const foreign = await call(a, operation.request(id));
        const missing = await call(a, operation.request(kind.missingId!));
        const malformed = await call(a, operation.request(kind.malformedId!));
        expect(foreign.status, `${label}: không bao giờ 403`).not.toBe(403);
        expect(foreign.status, `${label}: status`).toBe(kind.missingStatus ?? 404);
        expect(normalized(foreign), `${label}: khác phản hồi của id không tồn tại`).toEqual(normalized(missing));
        expect(normalized(malformed), `${label}: id sai định dạng khác phản hồi của id không tồn tại`).toEqual(normalized(missing));
      }
      expect(await kind.snapshot?.(pool), `${kind.name}: trạng thái đổi`).toEqual(before);
      expect(mutatingCalls(), `${kind.name}: gọi Google ghi`).toBe(writes);
    }

    it('SPEC-4/AC-41 alias A đọc đối tượng của alias B cùng hub (thư, hội thoại, tệp đính kèm, tệp tạm): 404 cùng status và body như id không tồn tại', async () => {
      for (const kind of aliasKinds()) await probe(kind, b, h1, ['read']);
    });

    it('SPEC-4/AC-42 thư mục gốc Drive của hub: mọi alias, cùng hub hay khác hub, nhận 404 cùng body', async () => {
      const hubKinds = kinds.filter((kind) => kind.scope === 'hub');
      expect(hubKinds.length, 'sổ phải có loại cấp hub').toBeGreaterThan(0);
      for (const kind of hubKinds) {
        for (const operation of kind.operations) {
          const replies = [];
          for (const who of [a, b, d]) replies.push(await call(who, operation.request('')));
          for (const reply of replies) {
            expect(reply.status, `${kind.name} / ${operation.name}`).toBe(404);
            expect(normalized(reply), `${kind.name} / ${operation.name}`).toEqual(normalized(replies[0]!));
          }
        }
      }
    });

    it('SPEC-4/AC-78 alias A sửa, chia sẻ, xóa đối tượng của B (cùng hub) và của D (khác hub) và gọi id "!!!": mọi phản hồi 404 cùng body như id không tồn tại, đối tượng không đổi', async () => {
      for (const kind of aliasKinds()) {
        await probe(kind, b, h1, CATEGORIES);
        await probe(kind, d, h2, CATEGORIES);
      }
    });

    it('DSN-1/RZ-90 sổ đăng ký đầy đủ: mỗi loại khai đủ bốn nhóm thao tác hoặc lý do không có route, và mọi route mail, tệp, Drive nhắm id đều thuộc một loại đã đăng ký', () => {
      for (const kind of kinds) {
        const present = new Set(kind.operations.map((operation) => operation.category));
        for (const category of CATEGORIES) expect(present.has(category) || (kind.notApplicable?.[category] ?? '') !== '', `${kind.name}: thiếu nhóm ${category}`).toBe(true);
        if (kind.scope === 'alias') {
          expect(kind.create, `${kind.name}: thiếu create`).toBeTypeOf('function');
          expect(kind.missingId && kind.malformedId, `${kind.name}: thiếu id lạ hay id sai định dạng`).toBeTruthy();
        }
      }
      const claimed = kinds.flatMap((kind) => kind.operations.map((operation) => operation.request('x')));
      const routes = discoverRoutes(harness.app)
        .map((route) => `${route.method} ${route.path}`)
        .filter((key) => SCANNED_PREFIXES.some((prefix) => key.split(' ')[1]!.startsWith(prefix)));
      // Route mới nhắm đối tượng mà chưa đăng ký loại: lộ ra ở đây.
      expect(
        routes.filter((key) => !NOT_ID_TARGETED.includes(key) && !claimed.some((request) => routeMatches(key, request.method, request.path))),
        'route chưa có loại đối tượng đăng ký',
      ).toEqual([]);
    });
  });
}
