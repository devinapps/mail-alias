import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { TempFilesModule } from '../../src/temp-files/temp-files.module';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-39, DSN-1/DM-32, DM-40, RZ-63: hạn mức khi nhận byte, kiểm trong giao dịch khóa dòng tài khoản alias.
const PASSWORD = 'Aa1!aaaa';
const MB = 1_048_576;
const STREAM = 'application/offset+octet-stream';
const TOTAL_LIMIT = 52_428_800;

describe('Hạn mức tệp chưa gửi (PLAN-4/TK-39)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let tempDir: string;
  let a: { id: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'quota-'));
    harness = await startHarness([TempFilesModule.register({ tempDir })]);
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0006_import_staged.sql'), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE staged_file');
    for (const name of readdirSync(tempDir)) rmSync(join(tempDir, name), { recursive: true, force: true });
    hubId = (await seedMailHub(pool, fake)).hubId;
    const { account } = await seedMailAlias(pool, hubId, { address: testAddress(`qt${(sequence += 1)}-${randomUUID().slice(0, 8)}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    a = { id: account.id, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  });

  const create = (size: number, draftId: string) =>
    fetch(`${harness.baseUrl}/api/mail/uploads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ draftId, name: 'tai-lieu.pdf', size, contentType: 'application/pdf' }),
    });
  const patch = (id: string, offset: number, body: Buffer) =>
    fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'PATCH', headers: { cookie: a.cookie, 'content-type': STREAM, 'upload-offset': String(offset) }, body });
  const reason = async (response: Response) => ((await response.json()) as { details?: { reason?: string } }).details?.reason;
  // Tệp chưa gửi có sẵn của alias (không cần byte trên đĩa: hạn mức tính theo SUM(size)).
  const seed = async (size: number, draftId: string) => {
    await pool.query(`INSERT INTO staged_file (alias_id, draft_id, original_name, size, content_type, disk_path) VALUES ($1, $2, 'cu.bin', $3, 'application/octet-stream', $4)`, [a.id, draftId, size, join(tempDir, randomUUID())]);
  };
  const total = async () => Number((await pool.query<{ t: string }>('SELECT COALESCE(SUM(size), 0) AS t FROM staged_file WHERE alias_id = $1', [a.id])).rows[0]!.t);

  it('SPEC-3/AC-39 hai tệp 13 MB trong một thư: tệp thứ hai bị từ chối với thông báo tổng thư quá 25 MB', async () => {
    expect((await create(13 * MB, 'thu-1')).status).toBe(201);
    const second = await create(13 * MB, 'thu-1');
    expect(second.status).toBe(413);
    expect(await reason(second)).toBe('MESSAGE_TOTAL_EXCEEDED');
    expect(await total()).toBe(13 * MB);
    // Bản soạn khác của cùng alias không bị tính vào tổng thư.
    expect((await create(13 * MB, 'thu-2')).status).toBe(201);
  });

  it('SPEC-3/AC-40 alias có 45 MB chưa gửi: tệp 10 MB bị từ chối vượt 50 MB, tệp 5 MB (tổng đúng 52 428 800) được nhận', async () => {
    await seed(25 * MB, 'ban-1');
    await seed(20 * MB, 'ban-2');
    const tooBig = await create(10 * MB, 'ban-3');
    expect(tooBig.status).toBe(413);
    expect(await reason(tooBig)).toBe('UNSENT_TOTAL_EXCEEDED');
    expect(await total()).toBe(45 * MB);

    const fits = await create(5 * MB, 'ban-3');
    expect(fits.status).toBe(201);
    const { uploadId } = (await fits.json()) as { uploadId: string };
    expect((await patch(uploadId, 0, Buffer.alloc(5 * MB, 1))).status).toBe(200);
    expect(await total()).toBe(TOTAL_LIMIT);
  });

  it('SPEC-3/AC-75 alias có 35 MB chưa gửi, tải song song hai tệp 10 MB: đúng một tệp được nhận, tổng không vượt 52 428 800', async () => {
    await seed(25 * MB, 'ban-1');
    await seed(10 * MB, 'ban-2');
    const results = await Promise.all([create(10 * MB, 'ban-3'), create(10 * MB, 'ban-4')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 413]);
    const rejected = results.find((r) => r.status === 413)!;
    expect(await reason(rejected)).toBe('UNSENT_TOTAL_EXCEEDED');
    expect(await total()).toBeLessThanOrEqual(TOTAL_LIMIT);
    expect(await total()).toBe(45 * MB);
  });

  it('SPEC-3/AC-76 13 107 200 và 13 107 200 byte được nhận; 13 107 200 và 13 107 201 byte bị từ chối ở tệp thứ hai', async () => {
    expect((await create(13_107_200, 'thu-1')).status).toBe(201);
    expect((await create(13_107_200, 'thu-1')).status).toBe(201);
    expect(await total()).toBe(26_214_400);

    expect((await create(13_107_200, 'thu-2')).status).toBe(201);
    const over = await create(13_107_201, 'thu-2');
    expect(over.status).toBe(413);
    expect(await reason(over)).toBe('MESSAGE_TOTAL_EXCEEDED');
    expect(await total()).toBe(26_214_400 + 13_107_200);
  });

  it('SPEC-3/AC-74 server đếm byte thực, không tin kích thước khai báo: gửi quá phần khai báo thì xóa phần đã nhận và trả 413', async () => {
    const created = await create(1000, 'thu-1');
    const { uploadId } = (await created.json()) as { uploadId: string };
    const response = await patch(uploadId, 0, Buffer.alloc(2000, 1));
    expect(response.status).toBe(413);
    expect(readdirSync(tempDir)).toEqual([]);
    expect(await total()).toBe(0);
  });
});
