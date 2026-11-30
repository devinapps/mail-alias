import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-70, DSN-1/API-100 tới API-104, RZ-101, DM-49, DM-50: chữ ký và logo theo alias.
const PASSWORD = 'Aa1!aaaa';
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const png = (size: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size - 8, 7)]);
const jpg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4, 9)]);

interface User {
  id: string;
  address: string;
  cookie: string;
}

describe('API chữ ký (PLAN-4/TK-70)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let a: User;
  let b: User;
  let admin: User;
  let written: string[];
  let restore: (() => void) | undefined;

  const login = async (account: { id: string; address: string }): Promise<User> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };
  const call = (user: User | null, method: string, path: string, body?: BodyInit, type = 'application/json') =>
    fetch(`${harness.baseUrl}/api/mail/signature${path}`, { method, headers: { ...(user ? { cookie: user.cookie } : {}), ...(body === undefined ? {} : { 'content-type': type }) }, ...(body === undefined ? {} : { body }) });
  const put = (user: User | null, payload: unknown) => call(user, 'PUT', '', JSON.stringify(payload));
  const uploadLogo = (user: User | null, bytes: Buffer, type = 'application/octet-stream') => call(user, 'PUT', '/logo', new Uint8Array(bytes), type);
  const read = async (user: User) => (await call(user, 'GET', '')).json() as Promise<{ html: string; autoInsert: boolean; logo: { sha256: string; type: string } | null }>;
  const captureStdout = (): void => {
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      written.push(chunk.toString());
      return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    restore = () => {
      process.stdout.write = original;
    };
  };

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    // Harness chỉ chạy 0001 tới 0005 và 0009; bảng thư (0006, 0007) và chữ ký (0052) thêm trực tiếp.
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0052_alias_signature.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    hubId = await seedHub(pool);
    a = await login((await seedAccount(pool, { hubId, password: PASSWORD })).account);
    b = await login((await seedAccount(pool, { hubId, password: PASSWORD })).account);
    admin = await login((await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD })).account);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE alias_signature');
    written = [];
  });
  afterEach(() => restore?.());

  it('DSN-1/API-100 chưa có dòng thì trả chữ ký rỗng, autoInsert true, logo null; chưa đăng nhập 401', async () => {
    expect(await read(a)).toEqual({ html: '', autoInsert: true, logo: null });
    expect((await call(null, 'GET', '')).status).toBe(401);
  });

  it('SPEC-3/AC-151 A và B cùng hub lưu chữ ký riêng, mỗi người chỉ thấy chữ ký của mình', async () => {
    expect((await put(a, { html: '<p>Chữ ký A</p>', autoInsert: true })).status).toBe(200);
    expect((await put(b, { html: '<p>Chữ ký B</p>', autoInsert: false })).status).toBe(200);
    expect(await read(a)).toEqual({ html: '<p>Chữ ký A</p>', autoInsert: true, logo: null });
    expect(await read(b)).toEqual({ html: '<p>Chữ ký B</p>', autoInsert: false, logo: null });
  });

  it('SPEC-3/AC-152 admin bị từ chối API đọc và API sửa với cùng lỗi quyền; A gửi địa chỉ và id của B trong body chỉ đổi chữ ký của A', async () => {
    await put(b, { html: '<p>Chữ ký B</p>', autoInsert: true });
    const reads = await call(admin, 'GET', '');
    const writes = await put(admin, { html: '<p>x</p>', autoInsert: true });
    expect([reads.status, writes.status]).toEqual([403, 403]);
    expect(((await reads.json()) as { details?: { reason?: string } }).details?.reason).toBe('admin_has_no_mailbox');
    expect(((await writes.json()) as { details?: { reason?: string } }).details?.reason).toBe('admin_has_no_mailbox');

    const response = await put(a, { html: '<p>Của A</p>', autoInsert: true, address: b.address, accountId: b.id, id: b.id });
    expect(response.status).toBe(200);
    expect((await read(a)).html).toBe('<p>Của A</p>');
    expect((await read(b)).html).toBe('<p>Chữ ký B</p>');
    expect((await pool.query('SELECT count(*)::int AS n FROM alias_signature')).rows[0]).toEqual({ n: 2 });
  });

  it('DSN-1/API-101 trả stripped true khi bộ lọc bỏ phần tử, false khi không; html đã lưu là bản đã lọc', async () => {
    const dirty = await put(a, { html: '<p onclick="x()">Lan</p><script>1</script><font color="red">đỏ</font>', autoInsert: true });
    expect(await dirty.json()).toEqual({ html: '<p>Lan</p><span style="color:#ff0000">đỏ</span>', autoInsert: true, stripped: true });
    expect((await read(a)).html).toBe('<p>Lan</p><span style="color:#ff0000">đỏ</span>');
    const clean = await put(a, { html: '<p>Lan</p>', autoInsert: false });
    expect(await clean.json()).toEqual({ html: '<p>Lan</p>', autoInsert: false, stripped: false });
  });

  it('DSN-1/API-101 chữ ký rỗng sau lọc được lưu là chuỗi rỗng; body sai kiểu 400', async () => {
    expect(await (await put(a, { html: '<p><br></p>', autoInsert: true })).json()).toEqual({ html: '', autoInsert: true, stripped: false });
    expect((await put(a, { html: 1, autoInsert: true })).status).toBe(400);
    expect((await put(a, { html: '', autoInsert: 'yes' })).status).toBe(400);
  });

  it('DSN-1/API-101 body quá 100 KB trả 413, không đổi chữ ký cũ', async () => {
    await put(a, { html: '<p>cũ</p>', autoInsert: true });
    const response = await put(a, { html: '<p>' + 'x'.repeat(102_400) + '</p>', autoInsert: true });
    expect(response.status).toBe(413);
    expect((await read(a)).html).toBe('<p>cũ</p>');
  });

  it('SPEC-3/AC-163 chữ ký đúng 10 000 ký tự sau lọc được lưu, 10 001 bị từ chối SIGNATURE_TOO_LONG và chữ ký cũ giữ nguyên; log không chứa nội dung', async () => {
    captureStdout();
    const ok = '<p>' + 'ế'.repeat(9_993) + '</p>';
    expect([...ok]).toHaveLength(10_000);
    expect((await put(a, { html: ok, autoInsert: true })).status).toBe(200);
    const tooLong = '<p>' + 'ế'.repeat(9_994) + '</p>';
    const rejected = await put(a, { html: tooLong, autoInsert: true });
    expect(rejected.status).toBe(400);
    expect(((await rejected.json()) as { code: string }).code).toBe('SIGNATURE_TOO_LONG');
    expect((await read(a)).html).toBe(ok);
    // Dán 10 001 ký tự nhưng sau lọc còn ≤ 10 000 thì nhận (giới hạn tính sau lọc).
    expect((await put(a, { html: '<script>1</script>' + ok, autoInsert: true })).status).toBe(200);
    restore?.();
    expect(written.join('')).not.toContain('ếếếế');
  });

  it('DSN-1/RZ-101 log của route chữ ký không ghi nội dung chữ ký hay logo', async () => {
    captureStdout();
    await put(a, { html: '<p>ZZ-SIG-MARK</p>', autoInsert: true });
    await uploadLogo(a, png(300));
    await read(a);
    restore?.();
    expect(written.join('')).not.toContain('ZZ-SIG-MARK');
  });

  it('SPEC-3/AC-154 và DSN-1/API-102 PNG 204 800 byte và JPG 50 KB được nhận, trả {sha256, type}; logo mới thay logo cũ', async () => {
    const big = png(204_800);
    const first = await uploadLogo(a, big, 'image/gif');
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ sha256: sha256(big), type: 'image/png' });
    const small = jpg(50 * 1024);
    expect(await (await uploadLogo(a, small)).json()).toEqual({ sha256: sha256(small), type: 'image/jpeg' });
    expect((await read(a)).logo).toEqual({ sha256: sha256(small), type: 'image/jpeg' });
    expect((await pool.query('SELECT count(*)::int AS n FROM alias_signature')).rows[0]).toEqual({ n: 1 });
  });

  it('SPEC-3/AC-154 và DSN-1/API-102 PNG 204 801 byte, GIF, SVG đuôi .png và PNG 300 KB bị từ chối LOGO_INVALID, không lưu byte nào', async () => {
    const attempts = [png(204_801), Buffer.from('GIF89a' + 'x'.repeat(10_000)), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + ' '.repeat(10_000) + '</svg>'), png(300 * 1024), Buffer.alloc(0)];
    for (const bytes of attempts) {
      const response = await uploadLogo(a, bytes, 'image/png');
      expect(response.status, String(bytes.length)).toBe(400);
      expect(((await response.json()) as { code: string }).code).toBe('LOGO_INVALID');
    }
    expect((await pool.query('SELECT count(*)::int AS n FROM alias_signature WHERE logo IS NOT NULL')).rows[0]).toEqual({ n: 0 });
    expect((await read(a)).logo).toBeNull();
  });

  it('DSN-1/API-102 admin 403, chưa đăng nhập 401', async () => {
    expect((await uploadLogo(admin, png(100))).status).toBe(403);
    expect((await uploadLogo(null, png(100))).status).toBe(401);
  });

  it('DSN-1/API-103 trả byte logo của chính alias với tiêu đề an toàn; sha256 không khớp hay chưa có logo thì 404; logo của alias khác không đọc được', async () => {
    const bytes = png(1_000);
    const hash = sha256(bytes);
    expect((await call(a, 'GET', `/logo/${hash}`)).status).toBe(404);
    await uploadLogo(a, bytes);
    const response = await call(a, 'GET', `/logo/${hash}`);
    expect(response.status).toBe(200);
    const got = Buffer.from(await response.arrayBuffer());
    expect(got.equals(bytes)).toBe(true);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-disposition')).toBe('inline');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-security-policy')).toBe('sandbox');
    expect((await call(a, 'GET', `/logo/${'0'.repeat(64)}`)).status).toBe(404);
    expect((await call(b, 'GET', `/logo/${hash}`)).status).toBe(404);
    expect((await call(admin, 'GET', `/logo/${hash}`)).status).toBe(403);
    expect((await call(null, 'GET', `/logo/${hash}`)).status).toBe(401);
  });

  it('SPEC-3/AC-153 logo của chính alias được giữ trong chữ ký, logo của B (sha256 khác) thành chữ alt', async () => {
    const mine = png(500);
    const theirs = jpg(500);
    const mineHash = sha256(mine);
    await uploadLogo(a, mine);
    await uploadLogo(b, theirs);
    const html = `<p>x</p><img src="/api/mail/signature/logo/${mineHash}" alt="Logo A"><img src="/api/mail/signature/logo/${sha256(theirs)}" alt="Logo B">`;
    const saved = (await (await put(a, { html, autoInsert: true })).json()) as { html: string; stripped: boolean };
    expect(saved.html).toBe(`<p>x</p><img src="/api/mail/signature/logo/${mineHash}" alt="Logo A" />Logo B`);
    expect(saved.stripped).toBe(true);
  });

  it('DSN-1/API-104 xóa logo trả 204 và ảnh logo trong chữ ký đã lưu thành chữ alt ở lần đọc kế tiếp', async () => {
    const bytes = png(500);
    const hash = sha256(bytes);
    await uploadLogo(a, bytes);
    await put(a, { html: `<img src="/api/mail/signature/logo/${hash}" alt="Logo A">`, autoInsert: true });
    expect((await read(a)).html).toContain('<img');
    expect((await call(a, 'DELETE', '/logo')).status).toBe(204);
    expect(await read(a)).toEqual({ html: 'Logo A', autoInsert: true, logo: null });
    expect((await call(a, 'GET', `/logo/${hash}`)).status).toBe(404);
    expect((await call(admin, 'DELETE', '/logo')).status).toBe(403);
    expect((await call(null, 'DELETE', '/logo')).status).toBe(401);
  });

  it('DSN-1/DM-49 xóa tài khoản xóa chữ ký (ON DELETE CASCADE)', async () => {
    const { account } = await seedAccount(pool, { hubId, password: PASSWORD });
    await pool.query('INSERT INTO alias_signature (account_id, html) VALUES ($1, $2)', [account.id, '<p>x</p>']);
    await pool.query('DELETE FROM account WHERE id = $1', [account.id]);
    expect((await pool.query('SELECT 1 FROM alias_signature WHERE account_id = $1', [account.id])).rowCount).toBe(0);
  });
});
