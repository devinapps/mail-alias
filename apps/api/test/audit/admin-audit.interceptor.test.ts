import 'reflect-metadata';
import { Body, Controller, Get, Module, Param, Post } from '@nestjs/common';
import { IsString } from 'class-validator';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/common/errors/error-codes';
import { Roles } from '../../src/common/guards/roles.guard';
import { AuditAction } from '../../src/audit/audit-action.decorator';
import { skipAudit } from '../../src/audit/admin-audit.interceptor';
import { AuditAppendError, AuditService } from '../../src/audit/audit.service';
import { AuditModule } from '../../src/audit/audit.module';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const SECRET = 'MatKhauBiMat-9f3c1b7a';
const HASH = '$argon2id$v=19$m=65536,t=3,p=4$bimatbimatbimat';

class PayloadDto {
  @IsString()
  name!: string;
}

// Route giả của /api/admin: chỉ route gắn @AuditAction mới được interceptor ghi audit (DSN-1/RZ-44); route tự ghi audit thì không gắn.
@Roles('admin')
@Controller('api/admin/audit-probe')
class ProbeController {
  constructor(private readonly audit: AuditService) {}

  @Post('ok')
  @AuditAction('probe_ok')
  ok(@Body() body: Record<string, unknown>) {
    return { done: true, received: Object.keys(body).length };
  }

  @Post('conflict/:id')
  @AuditAction('probe_conflict')
  conflict(@Param('id') id: string) {
    throw new AppError('LAST_ADMIN', 409, { id: id.length });
  }

  @Post('validated')
  @AuditAction('probe_validated')
  validated(@Body() body: PayloadDto) {
    return body;
  }

  @Post('boom')
  @AuditAction('probe_boom')
  boom() {
    throw new Error(`lỗi lộ bí mật ${SECRET}`);
  }

  // DSN-1/RZ-44: lỗi mang cờ bỏ audit (chỉ service của DSN-1/API-51 gắn) không tạo dòng nào.
  @Post('skipped')
  @AuditAction('probe_skipped')
  skipped() {
    throw skipAudit(new AppError('BAD_REQUEST', 400, { confirm_text: 'x' }));
  }

  @Post('named')
  @AuditAction('probe_named', { target: (request) => (request.body as { address?: string } | undefined)?.address })
  named() {
    return { done: true };
  }

  // Route tự ghi audit: không gắn @AuditAction nên chỉ có đúng một dòng của chính nó.
  @Post('self-audited')
  async selfAudited() {
    await this.audit.append({ actor: 'tu-ghi', target: 'tu-ghi', action: 'probe_self', result: 'success' });
    return { done: true };
  }

  @Get('unaudited')
  unaudited() {
    return { done: true };
  }
}

// Gắn ở cả controller và method: vẫn một dòng, tên hành động của method.
@AuditAction('probe_class')
@Roles('admin')
@Controller('api/admin/audit-probe-twice')
class TwiceController {
  @Post()
  @AuditAction('probe_method')
  twice() {
    return { done: true };
  }
}

@Module({ imports: [AuditModule], controllers: [ProbeController, TwiceController] })
class AuditProbeModule {}

type Row = { actor: string; target: string; at: Date; source_ip: string | null; action: string; result: string };

describe('interceptor audit của /api/admin (DSN-1/RZ-44, SPEC-2/R-23)', () => {
  let harness: Harness;
  let pool: Pool;
  let adminCookie: string;
  let aliasCookie: string;
  let admin: { id: string; address: string };

  beforeAll(async () => {
    harness = await startHarness([AuditProbeModule]);
    pool = harness.pool;
    const hubId = await seedHub(pool);
    admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const alias = (await seedAccount(pool, { hubId })).account;
    adminCookie = await login(admin.address);
    aliasCookie = await login(alias.address);
  }, 240_000);
  afterAll(async () => harness?.close());
  afterEach(() => vi.restoreAllMocks());

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  async function login(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, password: PASSWORD }),
    });
    return cookieOf(response);
  }
  const call = (path: string, body: unknown, cookie?: string) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const rows = async () => (await pool.query<Row>('SELECT actor, target, at, host(source_ip) AS source_ip, action, result FROM audit_entry ORDER BY at, id')).rows;
  // Chạy một request và trả các dòng audit mới sinh ra (test chạy tuần tự trong DB riêng của file).
  async function produced(action: () => Promise<unknown>): Promise<Row[]> {
    const before = (await rows()).length;
    await action();
    return (await rows()).slice(before);
  }

  it('DSN-1/RZ-44 route giả thành công ghi đúng một dòng: actor, target, thời điểm, nguồn, kết quả', async () => {
    let status = 0;
    const written = await produced(async () => {
      status = (await call('/api/admin/audit-probe/ok', { note: 'x' }, adminCookie)).status;
    });
    expect(status).toBe(201);
    expect(written).toHaveLength(1);
    const [row] = written;
    expect(row).toMatchObject({ actor: admin.address, target: admin.address, source_ip: '127.0.0.1', action: 'probe_ok', result: 'success' });
    expect(row!.at).toBeInstanceOf(Date);
  });

  it('DSN-1/RZ-44 lỗi mang cờ bỏ audit: không INSERT, phản hồi vẫn là thân lỗi chuẩn', async () => {
    let response: Response | undefined;
    const written = await produced(async () => {
      response = await call('/api/admin/audit-probe/skipped', {}, adminCookie);
    });
    expect(response!.status).toBe(400);
    expect(((await response!.json()) as { details: unknown }).details).toEqual({ confirm_text: 'x' });
    expect(written).toHaveLength(0);
  });

  it('DSN-1/RZ-44 route giả bị từ chối bởi chính route (409) ghi đúng một dòng với kết quả theo mã lỗi, target là id trong đường dẫn', async () => {
    let status = 0;
    const written = await produced(async () => {
      status = (await call('/api/admin/audit-probe/conflict/some-target-id', {}, adminCookie)).status;
    });
    expect(status).toBe(409);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ actor: admin.address, target: 'some-target-id', source_ip: '127.0.0.1', action: 'probe_conflict', result: 'last_admin' });
  });

  it('DSN-1/RZ-44 guard từ chối (alias nhận 403) ghi đúng một dòng, actor là địa chỉ của người gọi, và phản hồi vẫn là thân lỗi chuẩn', async () => {
    let response: Response | undefined;
    const written = await produced(async () => {
      response = await call('/api/admin/audit-probe/ok', {}, aliasCookie);
    });
    expect(response!.status).toBe(403);
    expect(await response!.json()).toMatchObject({ code: 'FORBIDDEN', referenceId: expect.any(String) });
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'probe_ok', result: 'forbidden', source_ip: '127.0.0.1' });
    expect(written[0]!.actor).not.toBe(admin.address);
    expect(written[0]!.actor).toContain('@');
  });

  it('DSN-1/RZ-44 guard từ chối (chưa đăng nhập, 401) ghi đúng một dòng', async () => {
    let status = 0;
    const written = await produced(async () => {
      status = (await call('/api/admin/audit-probe/ok', {})).status;
    });
    expect(status).toBe(401);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ actor: 'anonymous', action: 'probe_ok', result: 'unauthorized', source_ip: '127.0.0.1' });
  });

  it('DSN-1/RZ-44 validation 400 ghi đúng một dòng', async () => {
    let status = 0;
    const written = await produced(async () => {
      status = (await call('/api/admin/audit-probe/validated', { name: 123 }, adminCookie)).status;
    });
    expect(status).toBe(400);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ actor: admin.address, action: 'probe_validated', result: 'bad_request' });
  });

  it('DSN-1/RZ-44 lỗi bất ngờ (500) ghi đúng một dòng và không đưa nội dung lỗi vào audit', async () => {
    let status = 0;
    const written = await produced(async () => {
      status = (await call('/api/admin/audit-probe/boom', {}, adminCookie)).status;
    });
    expect(status).toBe(500);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'probe_boom', result: 'internal_error' });
    expect(JSON.stringify(written)).not.toContain(SECRET);
  });

  it('DSN-1/RZ-44 decorator nhận hàm chọn target (địa chỉ trong body) cho cả nhánh thành công và nhánh bị từ chối', async () => {
    const target = testAddress('dich');
    const ok = await produced(() => call('/api/admin/audit-probe/named', { address: target }, adminCookie));
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({ actor: admin.address, target, action: 'probe_named', result: 'success' });
    const denied = await produced(() => call('/api/admin/audit-probe/named', { address: target }, aliasCookie));
    expect(denied).toHaveLength(1);
    expect(denied[0]).toMatchObject({ target, action: 'probe_named', result: 'forbidden' });
  });

  it('DSN-1/RZ-44 không route nào ghi hai: route tự ghi audit (không gắn decorator) một dòng, route không gắn gì không dòng, decorator ở cả controller và method một dòng', async () => {
    const self = await produced(() => call('/api/admin/audit-probe/self-audited', {}, adminCookie));
    expect(self.map((row) => row.action)).toEqual(['probe_self']);

    const none = await produced(() => fetch(`${harness.baseUrl}/api/admin/audit-probe/unaudited`, { headers: { cookie: adminCookie } }));
    expect(none).toEqual([]);

    const twice = await produced(() => call('/api/admin/audit-probe-twice', {}, adminCookie));
    expect(twice.map((row) => row.action)).toEqual(['probe_method']);
    const twiceDenied = await produced(() => call('/api/admin/audit-probe-twice', {}, aliasCookie));
    expect(twiceDenied.map((row) => `${row.action}:${row.result}`)).toEqual(['probe_method:forbidden']);
  });

  it('DSN-1/RZ-44 không lộ trường nhạy cảm: mật khẩu, mã băm, token trong body và cookie không vào bản ghi audit', async () => {
    const body = { password: SECRET, passwordHash: HASH, token: SECRET, address: testAddress('nhay-cam') };
    const written = [
      ...(await produced(() => call('/api/admin/audit-probe/ok', body, adminCookie))),
      ...(await produced(() => call('/api/admin/audit-probe/ok', body, aliasCookie))),
      ...(await produced(() => call('/api/admin/audit-probe/ok', body))),
      ...(await produced(() => call('/api/admin/audit-probe/validated', body, adminCookie))),
    ];
    expect(written).toHaveLength(4);
    const dump = JSON.stringify(written);
    for (const secret of [SECRET, HASH, 'argon2', adminCookie.split('=')[1]!, aliasCookie.split('=')[1]!]) expect(dump).not.toContain(secret);
    expect(written.every((row) => row.target === row.actor || row.target.length > 0)).toBe(true);
  });

  it('DSN-1/RZ-44 lỗi ghi audit không nuốt kết quả của route: thành công vẫn trả thân của route với thân của route, bị từ chối vẫn đúng mã lỗi', async () => {
    const audit = harness.app.get(AuditService, { strict: false });
    vi.spyOn(audit, 'append').mockRejectedValue(new AuditAppendError('Không ghi được bản ghi audit', '57P01'));

    const ok = await call('/api/admin/audit-probe/ok', { a: 1 }, adminCookie);
    expect(ok.status).toBe(201);
    expect(await ok.json()).toEqual({ done: true, received: 1 });

    const conflict = await call('/api/admin/audit-probe/conflict/x', {}, adminCookie);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: 'LAST_ADMIN', details: { id: 1 } });

    const forbidden = await call('/api/admin/audit-probe/ok', {}, aliasCookie);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: 'FORBIDDEN' });
    expect(audit.append).toHaveBeenCalledTimes(3);
  });

  it('DSN-1/RZ-44 target quá dài hay chứa ký tự NUL vẫn ghi đúng một dòng (không biến thành mất bản ghi)', async () => {
    const long = 'a'.repeat(600);
    const written = await produced(() => call(`/api/admin/audit-probe/conflict/${long}`, {}, adminCookie));
    expect(written).toHaveLength(1);
    expect(written[0]!.target).toBe('a'.repeat(512));
    const nul = await produced(() => call('/api/admin/audit-probe/conflict/ab%00cd', {}, adminCookie));
    expect(nul).toHaveLength(1);
    expect(nul[0]!.target).toBe('abcd');
  });
});
