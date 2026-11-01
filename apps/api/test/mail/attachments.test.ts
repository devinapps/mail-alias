import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { AttachmentLinkService } from '../../src/mail/attachment-list';
import { ThreadDetailService } from '../../src/mail/thread-detail.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 180_000 });

// PLAN-4/TK-43, DSN-1/API-78, API-79, DM-34, RZ-64: liệt kê và tải đính kèm; link ký sống 5 phút; luôn giao dạng tải về.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
const MIB = 1024 * 1024;

interface Attachment {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}
interface Body {
  id: string;
  content: string;
  attachments?: Attachment[];
}

const mime = (name: string): string => (name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html');
const attachmentPart = (name: string, bytes: Buffer): string[] => [
  `--OUTER`,
  `Content-Type: ${mime(name)}; name="${name}"`,
  `Content-Disposition: attachment; filename="${name}"`,
  'Content-Transfer-Encoding: base64',
  '',
  bytes.toString('base64'),
];

describe('POST .../attachments/{attachmentId}/link và GET /api/files/{token} (PLAN-4/TK-43)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let a: { id: string; address: string; cookie: string };
  let b: { id: string; address: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    // AppModule có client Gmail thật (PLAN-3): gắn client trỏ máy chủ Gmail giả.
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    for (const service of [AttachmentLinkService, ThreadDetailService]) (harness.app.get(service) as unknown as { client: GmailMailClient }).client = client;
    hub = await seedMailHub(pool, fake);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index');
    hub = await seedMailHub(pool, fake);
    a = await login(await unique('alias-a'));
    b = await login(await unique('alias-b'));
  });
  afterEach(() => vi.useRealTimers());

  const unique = async (label: string) => seedMailAlias(pool, hub.hubId, { address: testAddress(`${label}-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
  const login = async ({ account }: { account: { id: string; address: string } }) => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };

  // Thư multipart/mixed: phần nội dung lồng (alternative: văn bản thuần và HTML) cạnh các đính kèm. partId: nội dung '0' ('0.0', '0.1'), đính kèm '1', '2', ...
  const deliver = async (id: string, owner: { id: string }, files: Array<[string, Buffer]>): Promise<void> => {
    const raw = [
      `From: ${testAddress('nguoi-gui')}`,
      `To: ${hub.address}`,
      'Subject: Co dinh kem',
      `Message-ID: <${id}@example.invalid>`,
      'Content-Type: multipart/mixed; boundary="OUTER"',
      '',
      '--OUTER',
      'Content-Type: multipart/alternative; boundary="INNER"',
      '',
      '--INNER',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Noi dung van ban',
      '--INNER',
      'Content-Type: text/html; charset=UTF-8',
      '',
      '<p>Noi dung html</p>',
      '--INNER--',
      ...files.flatMap(([name, bytes]) => attachmentPart(name, bytes)),
      '--OUTER--',
      '',
    ].join('\r\n');
    await index(id, owner, raw);
  };
  const deliverPlain = async (id: string, owner: { id: string }): Promise<void> => {
    await index(id, owner, ['From: x', `To: ${hub.address}`, `Message-ID: <${id}@example.invalid>`, 'Content-Type: text/plain; charset=UTF-8', '', 'Chi co van ban'].join('\r\n'));
  };
  const index = async (id: string, owner: { id: string }, raw: string): Promise<void> => {
    hub.mailbox.deliver({ raw, id, threadId: `t-${id}`, internalDate: NOW });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, `t-${id}`, NOW]);
    await pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       VALUES ($1, $2, true, false, 'active', to_timestamp($3 / 1000.0))`,
      [owner.id, id, NOW],
    );
  };

  const body = async (who: { cookie: string }, id: string): Promise<Body> => {
    const response = await fetch(`${harness.baseUrl}/api/mail/messages/${id}/body`, { headers: { cookie: who.cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as Body;
  };
  const link = (who: { cookie: string }, messageId: string, attachmentId: string) =>
    fetch(`${harness.baseUrl}/api/mail/messages/${messageId}/attachments/${encodeURIComponent(attachmentId)}/link`, { method: 'POST', headers: { cookie: who.cookie } });
  const linkUrl = async (who: { cookie: string }, messageId: string, attachmentId: string): Promise<string> => {
    const response = await link(who, messageId, attachmentId);
    expect(response.status).toBe(200);
    return ((await response.json()) as { url: string }).url;
  };
  const download = (who: { cookie: string }, url: string) => fetch(`${harness.baseUrl}${url}`, { headers: { cookie: who.cookie } });

  it('SPEC-3/AC-43 PDF 25 MB cạnh nội dung lồng được liệt kê, nội dung vẫn hiện, hai lần tải giống từng byte đúng tên gốc; thư văn bản thuần không có danh sách', async () => {
    const pdf = randomBytes(25 * MIB);
    await deliver('m1', a, [['Bao cao.pdf', pdf]]);
    await deliverPlain('m2', a);

    const opened = await body(a, 'm1');
    expect(opened.content).toContain('Noi dung');
    expect(opened.attachments).toEqual([{ id: '1', name: 'Bao cao.pdf', size: pdf.length, mimeType: 'application/pdf' }]);

    const first = await download(a, await linkUrl(a, 'm1', '1'));
    expect(first.status).toBe(200);
    expect(first.headers.get('content-disposition')).toContain('attachment');
    expect(first.headers.get('content-disposition')).toContain("filename*=UTF-8''Bao%20cao.pdf");
    const firstBytes = Buffer.from(await first.arrayBuffer());
    expect(firstBytes.equals(pdf)).toBe(true);

    // Mở lại thư rồi tải lần nữa: cùng tệp, cùng byte.
    const reopened = await body(a, 'm1');
    expect(reopened.attachments).toEqual(opened.attachments);
    const second = await download(a, await linkUrl(a, 'm1', reopened.attachments![0]!.id));
    expect(Buffer.from(await second.arrayBuffer()).equals(firstBytes)).toBe(true);

    expect((await body(a, 'm2')).attachments ?? []).toEqual([]);
  });

  it('SPEC-3/R-20 tên có dấu giữ nguyên ở filename* (RFC 5987) và phần dự phòng chỉ có ASCII', async () => {
    await deliver('m1', a, [['Báo cáo.pdf', Buffer.from('PDF')]]);
    const response = await download(a, await linkUrl(a, 'm1', '1'));
    const disposition = response.headers.get('content-disposition') ?? '';
    expect(disposition).toContain("filename*=UTF-8''B%C3%A1o%20c%C3%A1o.pdf");
    expect(disposition).toMatch(/^attachment; filename="[\x20-\x7e]*";/);
    expect(await response.text()).toBe('PDF');
  });

  it('SPEC-3/AC-44 alias B dùng link của alias A hoặc xin link cho thư của A: 404; phần không phải đính kèm hay không có: 404; Gmail lỗi: 503', async () => {
    await deliver('m1', a, [['a.pdf', Buffer.from('PDF')]]);
    const url = await linkUrl(a, 'm1', '1');

    const stolen = await download(b, url);
    expect(stolen.status).toBe(404);
    expect(await stolen.text()).not.toContain('PDF');
    expect((await link(b, 'm1', '1')).status).toBe(404);
    expect((await link(b, '999999', '1')).status).toBe(404);
    expect((await download(a, '/api/files/khong-phai-token')).status).toBe(404);

    // Phần nội dung ('0.0', '0.1' là văn bản, '0' là multipart) và phần không có không phải đính kèm.
    for (const part of ['0', '0.0', '0.1', '9', '1.5']) expect((await link(a, 'm1', part)).status, part).toBe(404);

    expect((await download(a, url)).status).toBe(200);

    fake.failNext('messages.get', { status: 500 });
    expect((await link(a, 'm1', '1')).status).toBe(503);
    fake.failNext('messages.attachments.get', { status: 500 });
    expect((await download(a, url)).status).toBe(503);
  });

  it('SPEC-3/AC-109 link tạo lúc t tải được lúc t + 4 phút 59 giây, bị từ chối 410 lúc t + 5 phút 0 giây', async () => {
    await deliver('m1', a, [['a.pdf', Buffer.from('PDF')]]);
    // Phiên đăng nhập tạo bằng giờ thật nên mốc t là giờ thật.
    const t0 = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(t0);
    const url = await linkUrl(a, 'm1', '1');

    vi.setSystemTime(t0 + 299_000);
    const early = await download(a, url);
    expect(early.status).toBe(200);
    expect(await early.text()).toBe('PDF');

    vi.setSystemTime(t0 + 300_000);
    const late = await download(a, url);
    expect(late.status).toBe(410);
    expect(((await late.json()) as { code: string }).code).toBe('GONE');

    // Link của alias khác đã quá hạn vẫn là 404, không lộ rằng link từng có thật.
    expect((await download(b, url)).status).toBe(404);
  });

  it('SPEC-3/AC-46 a.html và b.svg tải về dạng tệp: Content-Type octet-stream, attachment, nosniff, không mở thành trang', async () => {
    await deliver('m1', a, [
      ['a.html', Buffer.from('<script>alert(1)</script>')],
      ['b.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ]);
    const names: Record<string, string> = { '1': 'a.html', '2': 'b.svg' };
    for (const [part, name] of Object.entries(names)) {
      const response = await download(a, await linkUrl(a, 'm1', part));
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/octet-stream');
      expect(response.headers.get('content-disposition')).toMatch(/^attachment;/);
      expect(response.headers.get('content-disposition')).toContain(`filename*=UTF-8''${name}`);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect((await response.text()).startsWith('<')).toBe(true);
    }
  });
});
