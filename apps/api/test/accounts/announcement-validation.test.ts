import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementsModule } from '../../src/accounts/announcements/announcements.module';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-21, SPEC-2/R-17, DSN-1/API-56 (confirm=false), DSN-1/RZ-38: kiểm đầu vào thông báo của admin và hỏi xác nhận. Task này KHÔNG gửi gì.
const PASSWORD = 'Aa1!aaaa';
const SUBJECT = 'Họp toàn công ty';
const BODY = 'Nội dung cuộc họp ngày mai';
const SUBJECT_EMPTY = 'ANNOUNCEMENT_SUBJECT_EMPTY';
const BODY_EMPTY = 'ANNOUNCEMENT_BODY_EMPTY';
const SUBJECT_LINE_BREAK = 'ANNOUNCEMENT_SUBJECT_LINE_BREAK';
const NO_RECIPIENTS = 'ANNOUNCEMENT_NO_RECIPIENTS';

interface ErrorBody {
  code: string;
  [key: string]: unknown;
}

describe('thông báo của admin: kiểm đầu vào và hỏi xác nhận (DSN-1/API-56 confirm=false, SPEC-2/R-17)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let cookie: string;

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const post = (body: unknown, withCookie: string | undefined = cookie) =>
    fetch(`${harness.baseUrl}/api/admin/announcements`, { method: 'POST', headers: { 'content-type': 'application/json', ...(withCookie ? { cookie: withCookie } : {}) }, body: JSON.stringify(body) });
  const ask = (fields: Record<string, unknown> = {}) => post({ subject: SUBJECT, body: BODY, confirm: false, ...fields });
  const codeOf = async (response: Response) => ((await response.json()) as ErrorBody).code;
  const auditRows = async () =>
    (await pool.query<{ actor: string; target: string; result: string }>("SELECT actor, target, result FROM audit_entry WHERE action = 'send_announcement' ORDER BY at, id")).rows;
  const seedRecipients = async (count: number, state: string = 'enabled') => {
    for (let i = 0; i < count; i += 1) await seedAccount(pool, { hubId, state: state as 'enabled' });
  };

  beforeAll(async () => {
    harness = await startHarness([AnnouncementsModule]);
    pool = harness.pool;
    hubId = await seedHub(pool);
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    cookie = await login(admin.address);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
  });
  beforeEach(async () => {
    // Chỉ giữ admin đang đăng nhập; mọi alias seed của test trước bị xóa cùng phiên của nó.
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM audit_entry');
  });

  it('SPEC-2/AC-50 4 alias enabled, 1 alias disabled, 1 admin, tiêu đề "Họp toàn công ty": admin được hỏi "Gửi Họp toàn công ty tới 4 alias?"', async () => {
    await seedRecipients(4);
    await seedRecipients(1, 'disabled');
    await seedAccount(pool, { role: 'admin', hubId: null });
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ n: 4, prompt: 'Gửi Họp toàn công ty tới 4 alias?' });
  });

  it('SPEC-2/AC-52 tiêu đề "Hi" + CR LF + "Bcc: ..." : từ chối với lỗi xuống dòng trong tiêu đề, không có câu hỏi xác nhận', async () => {
    await seedRecipients(2);
    const response = await ask({ subject: `Hi\r\nBcc: ${testAddress('x')}` });
    expect(response.status).toBe(400);
    const body = (await response.json()) as ErrorBody;
    expect(body.code).toBe(SUBJECT_LINE_BREAK);
    expect(body).not.toHaveProperty('prompt');
    expect(body).not.toHaveProperty('n');
  });

  it('SPEC-2/AC-52 chỉ CR, chỉ LF, hay xuống dòng ở cuối tiêu đề đều bị từ chối với cùng lỗi xuống dòng, kể cả khi xác nhận', async () => {
    await seedRecipients(2);
    for (const subject of ['Hi\rthere', 'Hi\nthere', 'Hi\r\n', '\nHi']) {
      for (const confirm of [false, true]) {
        const response = await ask({ subject, confirm });
        expect(response.status).toBe(400);
        expect(await codeOf(response)).toBe(SUBJECT_LINE_BREAK);
      }
    }
  });

  it('SPEC-2/AC-92 tiêu đề có ký tự tab: được chấp nhận, admin được hỏi xác nhận với đúng tiêu đề đó', async () => {
    await seedRecipients(3);
    const subject = 'Nghỉ\tlễ';
    const response = await ask({ subject });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ n: 3, prompt: `Gửi ${subject} tới 3 alias?` });
  });

  it('SPEC-2/AC-93 tiêu đề không rỗng, nội dung rỗng: từ chối với lỗi nội dung rỗng, khác lỗi của tiêu đề rỗng', async () => {
    await seedRecipients(2);
    const bodyEmpty = await ask({ body: '' });
    expect(bodyEmpty.status).toBe(400);
    const bodyCode = await codeOf(bodyEmpty);
    expect(bodyCode).toBe(BODY_EMPTY);
    const subjectEmpty = await ask({ subject: '' });
    expect(subjectEmpty.status).toBe(400);
    const subjectCode = await codeOf(subjectEmpty);
    expect(subjectCode).toBe(SUBJECT_EMPTY);
    expect(bodyCode).not.toBe(subjectCode);
  });

  it('SPEC-2/AC-114 tiêu đề gồm 3 dấu cách: từ chối với lỗi tiêu đề rỗng; lần khác nội dung chỉ có tab và xuống dòng: từ chối với lỗi nội dung rỗng', async () => {
    await seedRecipients(2);
    const first = await ask({ subject: '   ' });
    expect(first.status).toBe(400);
    expect(await codeOf(first)).toBe(SUBJECT_EMPTY);
    const second = await ask({ body: '\t\r\n\t\n' });
    expect(second.status).toBe(400);
    expect(await codeOf(second)).toBe(BODY_EMPTY);
  });

  it('SPEC-2/AC-114 tiêu đề chỉ có tab và xuống dòng vẫn là tiêu đề rỗng (ký tự trắng đi trước kiểm CR LF); thiếu trường hay sai kiểu coi như rỗng', async () => {
    await seedRecipients(2);
    for (const fields of [{ subject: '\t\r\n' }, { subject: '   ' }, { subject: 42 }, { subject: null }]) {
      const response = await ask(fields);
      expect(response.status).toBe(400);
      expect(await codeOf(response)).toBe(SUBJECT_EMPTY);
    }
    for (const fields of [{ body: '   ' }, { body: 7 }, { body: null }]) {
      const response = await ask(fields);
      expect(response.status).toBe(400);
      expect(await codeOf(response)).toBe(BODY_EMPTY);
    }
    const missingBody = await post({ subject: SUBJECT, confirm: false });
    expect(missingBody.status).toBe(400);
    expect(await codeOf(missingBody)).toBe(BODY_EMPTY);
  });

  it('DSN-1/API-56 bảng quyết định R-17: nhiều lỗi cùng lúc thì lỗi của hàng đầu tiên thắng (tiêu đề rỗng, rồi nội dung rỗng, rồi xuống dòng, rồi không có người nhận)', async () => {
    // Không có alias nào: mọi lỗi dưới đây còn lỗi "không có người nhận" nằm sau.
    expect(await codeOf(await ask({ subject: '', body: '' }))).toBe(SUBJECT_EMPTY);
    expect(await codeOf(await ask({ subject: 'a\nb', body: '' }))).toBe(BODY_EMPTY);
    expect(await codeOf(await ask({ subject: 'a\nb' }))).toBe(SUBJECT_LINE_BREAK);
  });

  it('DSN-1/API-56 không có alias nào nhận (chỉ admin, alias disabled, setup_incomplete, cleanup_pending): 400 với lỗi không có người nhận', async () => {
    await seedAccount(pool, { role: 'admin', hubId: null });
    for (const state of ['disabled', 'setup_incomplete', 'cleanup_pending']) await seedRecipients(1, state);
    const response = await ask();
    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe(NO_RECIPIENTS);
  });

  it('DSN-1/RZ-38 N chỉ đếm alias enabled: admin, alias disabled, setup_incomplete và cleanup_pending không được đếm', async () => {
    await seedRecipients(2);
    await seedAccount(pool, { role: 'admin', hubId: hubId });
    for (const state of ['disabled', 'setup_incomplete', 'cleanup_pending']) await seedRecipients(2, state);
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ n: 2, prompt: 'Gửi Họp toàn công ty tới 2 alias?' });
  });

  it('DSN-1/API-56 câu hỏi dùng đúng tiêu đề admin nhập; hỏi xác nhận không ghi gì ngoài một dòng audit thành công, không có nội dung trong audit', async () => {
    await seedRecipients(1);
    const accountsBefore = Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM account')).rows[0]!.n);
    const response = await ask({ body: 'NOI-DUNG-BI-MAT-123' });
    expect(response.status).toBe(200);
    expect(Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM account')).rows[0]!.n)).toBe(accountsBefore);
    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.result).toBe('success');
    expect(JSON.stringify((await pool.query('SELECT * FROM audit_entry')).rows)).not.toContain('NOI-DUNG-BI-MAT-123');
  });

  it('DSN-1/API-56 nhánh từ chối ghi đúng một dòng audit với mã lỗi, và không chứa nội dung hay tiêu đề', async () => {
    await seedRecipients(1);
    const response = await ask({ subject: 'TIEU-DE-XXX\r\n', body: 'NOI-DUNG-BI-MAT-456' });
    expect(response.status).toBe(400);
    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ result: SUBJECT_LINE_BREAK.toLowerCase() });
    const stored = JSON.stringify((await pool.query('SELECT * FROM audit_entry')).rows);
    expect(stored).not.toContain('NOI-DUNG-BI-MAT-456');
    expect(stored).not.toContain('TIEU-DE-XXX');
    expect(await response.text()).not.toContain('NOI-DUNG-BI-MAT-456');
  });

  it('DSN-1/API-56 alias gọi route bị 403 (một dòng audit từ chối), không có phiên bị 401, trường lạ bị từ chối', async () => {
    const aliasCaller = (await seedAccount(pool, { hubId })).account;
    const aliasCookie = await login(aliasCaller.address);
    expect((await post({ subject: SUBJECT, body: BODY, confirm: false }, aliasCookie)).status).toBe(403);
    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor: aliasCaller.address, result: 'forbidden' });
    expect((await post({ subject: SUBJECT, body: BODY, confirm: false }, '')).status).toBe(401);
    const extra = await ask({ role: 'admin' });
    expect(extra.status).toBe(400);
  });
});
