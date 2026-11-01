import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { TempFileStore } from '../../src/temp-files/temp-file-store';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-38, DSN-1/API-72, API-73, API-74, RZ-63: tải tệp lên tiếp tục được theo offset; server đếm byte thực lúc nhận.
const PASSWORD = 'Aa1!aaaa';
const MB = 1_048_576;
const LIMIT = 25 * MB; // 26 214 400
const STREAM = 'application/offset+octet-stream';

describe('POST, PATCH, HEAD /api/mail/uploads (PLAN-4/TK-38)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let tempDir: string;
  let a: { id: string; cookie: string };
  let b: { id: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'uploads-'));
    harness = await startHarness([], { tempDir });
    pool = harness.pool;
    // Harness chỉ chạy migration 0001 tới 0005 và 0009; bảng staged_file ở 0006.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0006_import_staged.sql'), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await pool.query('TRUNCATE staged_file');
    for (const name of readdirSync(tempDir)) rmSync(join(tempDir, name), { recursive: true, force: true });
    hubId = (await seedMailHub(pool, fake)).hubId;
    a = await login();
    b = await login();
  });

  const login = async () => {
    const { account } = await seedMailAlias(pool, hubId, { address: testAddress(`up${(sequence += 1)}-${randomUUID().slice(0, 8)}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };

  const create = (who: { cookie: string }, size: number, draftId = 'draft-1') =>
    fetch(`${harness.baseUrl}/api/mail/uploads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: who.cookie },
      body: JSON.stringify({ draftId, name: 'tai-lieu.pdf', size, contentType: 'application/pdf' }),
    });
  const started = async (who: { cookie: string }, size: number): Promise<string> => {
    const response = await create(who, size);
    expect(response.status).toBe(201);
    return ((await response.json()) as { uploadId: string }).uploadId;
  };
  const patch = (who: { cookie: string }, id: string, offset: number | string, body: Buffer) =>
    fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'PATCH', headers: { cookie: who.cookie, 'content-type': STREAM, 'upload-offset': String(offset) }, body });
  const head = (who: { cookie: string }, id: string) => fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'HEAD', headers: { cookie: who.cookie } });
  const offsetOf = async (who: { cookie: string }, id: string): Promise<number> => Number((await head(who, id)).headers.get('upload-offset'));
  // Đợi tới khi server xử lý xong lần ngắt: offset ổn định qua hai lần đọc.
  const settled = async (who: { cookie: string }, id: string): Promise<number> => {
    let last = -1;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const now = await offsetOf(who, id);
      if (now === last) return now;
      last = now;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('offset không ổn định');
  };
  const rows = async () => (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM staged_file')).rows[0]!.n;
  const diskBytes = () => readdirSync(tempDir).reduce((sum, name) => sum + statSync(join(tempDir, name)).size, 0);
  const sha = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
  const content = (size: number) => Buffer.alloc(size, 7);

  it('SPEC-3/AC-38 tệp 26 214 400 byte được nhận; tệp 26 214 401 byte bị từ chối và 0 byte được tải', async () => {
    const id = await started(a, LIMIT);
    const done = await patch(a, id, 0, content(LIMIT));
    expect(done.status).toBe(200);
    expect(done.headers.get('upload-offset')).toBe(String(LIMIT));
    expect(diskBytes()).toBe(LIMIT);
    expect(await rows()).toBe(1);

    await pool.query('TRUNCATE staged_file');
    for (const name of readdirSync(tempDir)) rmSync(join(tempDir, name));
    const rejected = await create(a, LIMIT + 1);
    expect(rejected.status).toBe(413);
    expect(diskBytes()).toBe(0);
    expect(readdirSync(tempDir)).toEqual([]);
    expect(await rows()).toBe(0);
  });

  it('SPEC-3/AC-74 client bỏ qua trình duyệt gửi 30 MB: server dừng trước byte 26 214 401, từ chối và tệp không được tính vào 50 MB', async () => {
    const id = await started(a, LIMIT);
    const store = harness.app.get(TempFileStore);
    const append = vi.spyOn(store, 'append');
    const response = await patch(a, id, 0, content(30 * MB));
    // Server từ chối giữa chừng: có thể đóng kết nối sớm, nhưng khi trả lời thì là 413.
    expect(response.status).toBe(413);
    const results = await Promise.all(append.mock.results.map((result) => result.value as Promise<{ written: number; exceeded: boolean }>));
    expect(results).toHaveLength(1);
    expect(results[0]!.exceeded).toBe(true);
    expect(results[0]!.written).toBeLessThanOrEqual(LIMIT);
    const counted = await pool.query<{ total: string }>('SELECT COALESCE(SUM(size), 0) AS total FROM staged_file WHERE alias_id = $1', [a.id]);
    expect(counted.rows[0]!.total).toBe('0');
  });

  it('SPEC-3/AC-107 client gửi thẳng 30 MB, server từ chối giữa chừng: 0 byte của tệp còn lại ở nơi lưu, kể cả phần đã nhận ở lần trước', async () => {
    const id = await started(a, LIMIT);
    expect((await patch(a, id, 0, content(20_000_000))).status).toBe(200);
    expect(diskBytes()).toBe(20_000_000);
    const response = await patch(a, id, 20_000_000, content(10_000_000));
    expect(response.status).toBe(413);
    await vi.waitFor(() => expect(diskBytes()).toBe(0));
    expect(readdirSync(tempDir)).toEqual([]);
    expect(await rows()).toBe(0);
  });

  it('SPEC-3/AC-42 tải 25 MB bị ngắt ở 60 %: HEAD trả offset đã nhận và tải tiếp từ đó, không bắt đầu lại', async () => {
    const whole = Buffer.from(Array.from({ length: LIMIT }, (_, i) => (i * 31 + 5) % 251));
    const id = await started(a, LIMIT);
    const sixty = Math.floor(LIMIT * 0.6);

    // Gửi 60 % rồi cắt kết nối.
    await new Promise<void>((resolve) => {
      const url = new URL(`${harness.baseUrl}/api/mail/uploads/${id}`);
      const req = httpRequest(url, { method: 'PATCH', headers: { cookie: a.cookie, 'content-type': STREAM, 'upload-offset': '0', 'content-length': String(LIMIT) } });
      req.on('error', () => undefined);
      req.write(whole.subarray(0, sixty), () => {
        // Chờ server thật sự đã ghi byte xuống đĩa trước khi ngắt (ghi xong vào socket chưa chắc server đã đọc, nhất là khi máy tải cao).
        void vi.waitFor(() => expect(diskBytes()).toBeGreaterThan(0), { timeout: 10_000 }).then(() => {
          req.destroy();
          resolve();
        });
      });
    });

    const received = await settled(a, id);
    expect(received).toBeGreaterThan(0);
    expect(received).toBeLessThanOrEqual(sixty);
    expect(statSync(join(tempDir, readdirSync(tempDir)[0]!)).size).toBe(received);

    // Tiếp tục từ offset do HEAD trả: phần còn lại, không gửi lại phần đã có.
    const resumed = await patch(a, id, received, whole.subarray(received));
    expect(resumed.status).toBe(200);
    expect(resumed.headers.get('upload-offset')).toBe(String(LIMIT));
    expect(sha(readFileSync(join(tempDir, readdirSync(tempDir)[0]!)))).toBe(sha(whole));
    expect(await rows()).toBe(1);
  });

  it('DSN-1/API-73 Upload-Offset sai trả 409 và không đổi tệp; thiếu hoặc không phải số trả 400', async () => {
    const id = await started(a, 1000);
    expect((await patch(a, id, 0, content(400))).status).toBe(200);
    expect((await patch(a, id, 0, content(100))).status).toBe(409);
    expect((await patch(a, id, 500, content(100))).status).toBe(409);
    expect((await patch(a, id, 'abc', content(100))).status).toBe(400);
    expect(await offsetOf(a, id)).toBe(400);
    expect(diskBytes()).toBe(400);
  });

  it('DSN-1/API-72 DSN-1/API-74 POST trả uploadId và offset 0, metadata lưu ở staged_file; uploadId của alias khác hoặc không có trả 404', async () => {
    const response = await create(a, 1000, 'ban-soan-9');
    expect(response.status).toBe(201);
    const body = (await response.json()) as { uploadId: string; offset: number };
    expect(body.offset).toBe(0);
    const row = (await pool.query('SELECT alias_id, original_name, size, content_type, draft_id, bytes_received, disk_path FROM staged_file WHERE id = $1', [body.uploadId])).rows[0];
    expect(row).toMatchObject({ alias_id: a.id, original_name: 'tai-lieu.pdf', size: '1000', content_type: 'application/pdf', draft_id: 'ban-soan-9', bytes_received: '0' });
    expect(String(row.disk_path).startsWith(tempDir)).toBe(true);

    expect(await offsetOf(a, body.uploadId)).toBe(0);
    expect((await head(b, body.uploadId)).status).toBe(404);
    expect((await patch(b, body.uploadId, 0, content(10))).status).toBe(404);
    expect((await head(a, randomUUID())).status).toBe(404);
    expect((await head(a, 'khong-phai-uuid')).status).toBe(404);
  });
});
