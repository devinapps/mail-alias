import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementsSendingModule } from '../../src/accounts/announcements/announcements.controller';
import { AnnouncementSender } from '../../src/accounts/announcements/announcement-sender.service';
import { LinkedMailboxChecker, linkedMailboxRejected } from '../../src/accounts/announcements/linked-mailbox.checker';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-23, SPEC-2/R-17, DSN-1/RZ-38: gửi thông báo của admin (API-56 xác nhận, API-57 trạng thái).
// Gmail và hộp thư liên kết là bản giả ghi lại lời gọi; DB, phiên, audit và khóa tư vấn là bản thật.
const PASSWORD = 'Aa1!aaaa';
const SUBJECT = 'Nghỉ lễ';
const BODY = 'Công ty nghỉ lễ ngày mai';
const LINKED = testAddress('an');

interface Sent {
  from: string;
  to: string;
  subject: string;
  raw: string;
  mailbox: string;
}

const header = (raw: string, name: string): string => new RegExp(`^${name}: (.*)$`, 'im').exec(raw)?.[1]?.trim() ?? '';
const decodeSubject = (value: string): string => value.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_m, b64: string) => Buffer.from(b64, 'base64').toString('utf8'));

describe('gửi thông báo của admin (DSN-1/API-56 confirm=true, API-57, SPEC-2/R-17)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let cookie: string;
  let adminAddress: string;
  let sender: AnnouncementSender;

  let sent: Sent[];
  let failTo: Set<string>;
  let gate: Promise<void> | null;
  let inFlight: number;
  let maxInFlight: number;
  let checkerCalls: { admin: string; announcements: number; sent: number }[];
  let checkerRejects: boolean;

  const gmail = {
    sendMessage: vi.fn(async (ref: { mailbox: string }, raw: string) => {
      const to = header(raw, 'To');
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (gate !== null) await gate;
        if (failTo.has(to)) throw new Error('boom');
        sent.push({ from: header(raw, 'From'), to, subject: decodeSubject(header(raw, 'Subject')), raw, mailbox: ref.mailbox });
        return { id: 'm' };
      } finally {
        inFlight -= 1;
      }
    }),
  };
  const checker = {
    assertSendable: vi.fn(async (admin: string) => {
      const announcements = Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM announcement')).rows[0]!.n);
      checkerCalls.push({ admin, announcements, sent: sent.length });
      if (checkerRejects) throw linkedMailboxRejected('no_licence');
      return LINKED;
    }),
  };

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const post = (body: unknown) =>
    fetch(`${harness.baseUrl}/api/admin/announcements`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
  const announce = (fields: Record<string, unknown> = {}) => post({ subject: SUBJECT, body: BODY, confirm: true, ...fields });
  const status = async (id: string) => {
    const response = await fetch(`${harness.baseUrl}/api/admin/announcements/${id}`, { headers: { cookie } });
    return { status: response.status, body: (await response.json()) as { recipient_count: number; sent_count: number; failures: { address: string }[] } };
  };
  const seedAliases = async (count: number): Promise<string[]> => {
    const addresses: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const address = testAddress(`alias${String(i + 1).padStart(2, '0')}`);
      await seedAccount(pool, { hubId, address });
      addresses.push(address);
    }
    return addresses;
  };
  const sendOk = async (fields: Record<string, unknown> = {}): Promise<string> => {
    const response = await announce(fields);
    expect(response.status).toBe(202);
    const { announcement_id } = (await response.json()) as { announcement_id: string };
    await sender.drain();
    return announcement_id;
  };

  beforeAll(async () => {
    harness = await startHarness([
      AnnouncementsSendingModule.register({
        imports: [],
        providers: [
          { provide: LinkedMailboxChecker, useValue: checker },
          { provide: GmailMailClient, useValue: gmail },
        ],
      }),
    ]);
    pool = harness.pool;
    sender = harness.app.get(AnnouncementSender);
    hubId = await seedHub(pool);
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    adminAddress = admin.address;
    cookie = await login(adminAddress);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
  });
  beforeEach(async () => {
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query('DELETE FROM announcement');
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    sent = [];
    failTo = new Set();
    gate = null;
    inFlight = 0;
    maxInFlight = 0;
    checkerCalls = [];
    checkerRejects = false;
    gmail.sendMessage.mockClear();
    checker.assertSendable.mockClear();
  });

  it('SPEC-2/AC-51 4 alias nhận, gửi tới alias thứ 2 lỗi: 3 alias nhận mỗi người một thư gửi tới chính mình, tổng 4, đã gửi 3, lỗi 1 kèm địa chỉ, hộp thư liên kết nhận thư tóm tắt', async () => {
    const aliases = await seedAliases(4);
    failTo.add(aliases[1]!);
    const id = await sendOk();
    const { body } = await status(id);
    expect(body.recipient_count).toBe(4);
    expect(body.sent_count).toBe(3);
    expect(body.failures).toHaveLength(1);
    expect(body.failures[0]!.address).toBe(aliases[1]);
    const toAliases = sent.filter((m) => m.to !== LINKED);
    expect(toAliases.map((m) => m.to).sort()).toEqual([aliases[0], aliases[2], aliases[3]]);
    for (const mail of toAliases) expect(mail.subject).toBe(SUBJECT);
    const summary = sent.filter((m) => m.to === LINKED);
    expect(summary).toHaveLength(1);
    expect(Buffer.from(summary[0]!.raw.split(/\r\n\r\n/)[1]!.replace(/\s/g, ''), 'base64').toString('utf8')).toContain(aliases[1]!);
    // Một alias lỗi không làm bản ghi lỗi của alias khác biến mất và không làm vòng dừng: alias thứ 3 và 4 vẫn được gửi.
    expect(toAliases).toHaveLength(3);
  });

  it('SPEC-2/AC-94 12 alias nhận: không lúc nào có hơn 5 thư đang được gửi cùng lúc', async () => {
    await seedAliases(12);
    let open!: () => void;
    gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const response = await announce();
    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(gmail.sendMessage.mock.calls.length).toBe(5));
    expect(inFlight).toBe(5);
    gate = null;
    open();
    await sender.drain();
    expect(maxInFlight).toBe(5);
    expect(sent.filter((m) => m.to !== LINKED)).toHaveLength(12);
  });

  it('SPEC-2/AC-112 hộp thư liên kết đặt cho admin, 3 alias enabled: 3 alias nhận thư gửi từ hộp thư liên kết, thư tóm tắt tới hộp thư liên kết; kiểm hộp thư trước khi INSERT và trước mọi thư', async () => {
    await seedAliases(3);
    await sendOk();
    expect(checkerCalls).toEqual([{ admin: adminAddress, announcements: 0, sent: 0 }]);
    expect(sent.filter((m) => m.to !== LINKED)).toHaveLength(3);
    for (const mail of sent) {
      expect(mail.from).toBe(LINKED);
      expect(mail.mailbox).toBe(LINKED);
    }
    expect(sent.filter((m) => m.to === LINKED)).toHaveLength(1);
  });

  it('SPEC-2/AC-112 hộp thư liên kết không dùng được: 422, không INSERT announcement, không thư nào được gửi', async () => {
    await seedAliases(3);
    checkerRejects = true;
    const response = await announce();
    expect(response.status).toBe(422);
    expect(((await response.json()) as { code: string }).code).toBe('LINKED_MAILBOX_UNUSABLE');
    expect((await pool.query('SELECT 1 FROM announcement')).rowCount).toBe(0);
    expect(gmail.sendMessage).not.toHaveBeenCalled();
  });

  it('SPEC-2/AC-115 admin bấm xác nhận hai lần liên tiếp, 4 alias: lần hai bị 409 khi đợt đầu còn đang gửi, mỗi alias nhận đúng một thư', async () => {
    await seedAliases(4);
    let open!: () => void;
    gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const first = await announce();
    expect(first.status).toBe(202);
    const second = await announce();
    expect(second.status).toBe(409);
    gate = null;
    open();
    await sender.drain();
    expect((await pool.query('SELECT 1 FROM announcement')).rowCount).toBe(1);
    const toAliases = sent.filter((m) => m.to !== LINKED).map((m) => m.to);
    expect(new Set(toAliases).size).toBe(4);
    expect(toAliases).toHaveLength(4);
    // Khóa đã nhả khi đợt xong: gửi đợt mới được.
    expect((await announce()).status).toBe(202);
    await sender.drain();
  });

  it('SPEC-2/AC-116 đợt gửi tới 4 alias, alias thứ 2 lỗi, bấm "gửi lại cho các alias lỗi": chỉ alias thứ 2 nhận thư, 3 alias kia không nhận thư thứ hai, bấm lần nữa không gửi trùng', async () => {
    const aliases = await seedAliases(4);
    failTo.add(aliases[1]!);
    const original = await sendOk();
    sent = [];
    failTo.clear();
    const retried = await sendOk({ retry_of: original });
    expect(sent.filter((m) => m.to !== LINKED).map((m) => m.to)).toEqual([aliases[1]]);
    expect((await status(retried)).body).toMatchObject({ recipient_count: 1, sent_count: 1, failures: [] });
    expect((await status(original)).body.failures).toEqual([]);
    sent = [];
    await sendOk({ retry_of: original });
    expect(sent.filter((m) => m.to !== LINKED)).toEqual([]);
  });

  it('SPEC-6/AC-97 đợt gốc 4 alias, alias thứ 2 lỗi: hỏi xác nhận gửi lại kèm retry_of trả n = 1 và "Gửi Nghỉ lễ tới 1 alias?"', async () => {
    const aliases = await seedAliases(4);
    failTo.add(aliases[1]!);
    const original = await sendOk();
    const response = await post({ subject: SUBJECT, body: BODY, confirm: false, retry_of: original });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ n: 1, prompt: 'Gửi Nghỉ lễ tới 1 alias?' });
    // Alias lỗi không còn enabled thì không được đếm.
    await pool.query("UPDATE account SET state = 'disabled' WHERE lower(address) = lower($1)", [aliases[1]]);
    const after = await post({ subject: SUBJECT, body: BODY, confirm: false, retry_of: original });
    expect(after.status).toBe(400);
  });

  // Phần đầu thư (trước dòng trống), gỡ gấp dòng: dòng bắt đầu bằng khoảng trắng nối vào header trước.
  const headerLines = (raw: string): string[] => raw.split('\r\n\r\n')[0]!.split('\r\n');

  it('SPEC-4/AC-55 tiêu đề dài có dấu: mỗi encoded-word không quá 75 ký tự, Subject được gấp dòng và đọc lại đúng tiêu đề', async () => {
    const subject = 'Thông báo nghỉ lễ Quốc khánh và lịch làm bù của toàn công ty năm nay';
    const aliases = await seedAliases(1);
    await sendOk({ subject });
    const raw = sent.find((m) => m.to === aliases[0])!.raw;
    const lines = headerLines(raw);
    const start = lines.findIndex((line) => line.startsWith('Subject:'));
    const folded = [lines[start]!];
    for (let i = start + 1; i < lines.length && /^[ \t]/.test(lines[i]!); i += 1) folded.push(lines[i]!);
    expect(folded.length).toBeGreaterThan(1);
    const words = folded.join(' ').match(/=\?UTF-8\?B\?[^?]*\?=/g)!;
    expect(words.length).toBeGreaterThan(1);
    for (const word of words) expect(word.length).toBeLessThanOrEqual(75);
    expect(words.map((w) => Buffer.from(w.slice(10, -2), 'base64').toString('utf8')).join('')).toBe(subject);
  });

  it('SPEC-4/AC-87 tiêu đề chứa U+0085 và U+2028 (NUL không tới được đây vì cột text của Postgres từ chối): không sinh thêm header, ký tự điều khiển bị loại', async () => {
    const aliases = await seedAliases(1);
    await sendOk({ subject: 'Hop\u0085Bcc: x@example.invalid\u2028X-Evil: 1khan' });
    const raw = sent.find((m) => m.to === aliases[0])!.raw;
    const names = headerLines(raw).filter((line) => !/^[ \t]/.test(line)).map((line) => line.slice(0, line.indexOf(':')));
    expect(names).toEqual(['From', 'To', 'Subject', 'MIME-Version', 'Content-Type', 'Content-Transfer-Encoding']);
    expect(raw).not.toMatch(/[\u0085\u2028]/);
    expect(sent.find((m) => m.to === aliases[0])!.subject).toBe('HopBcc: x@example.invalidX-Evil: 1khan');
  });

  it('DSN-1/API-57 id không có thì 404', async () => {
    expect((await status('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await status('khong-phai-uuid')).status).toBe(404);
  });
});
