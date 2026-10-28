import 'reflect-metadata';
import { Controller, Get, type DynamicModule, Module, Param, Req } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { ErrorCode, STANDARD_MESSAGE } from '../errors/error-codes';
import { HttpExceptionFilter } from '../errors/http-exception.filter';
import { createLogger } from '../logging/logger';
import { ALIAS_OBJECT_LOOKUP, AliasIsolationGuard, IsolatedObject, type AliasObjectLookup, aliasObjectNotFound } from './alias-isolation.guard';
import { GuardsModule } from './guards.module';
import { Roles, RolesGuard } from './roles.guard';
import { Public, SESSION_READER, SessionGuard, type Session, type SessionReader, getSession } from './session.guard';

const ALIAS_A: Session = { accountId: 'alias-a', role: 'alias' };
const ADMIN: Session = { accountId: 'admin-1', role: 'admin' };

@Controller('probe')
class ProbeController {
  @Get('protected')
  protectedRoute(@Req() request: object) {
    return { ok: true, accountId: getSession(request)?.accountId };
  }

  @Public()
  @Get('public')
  publicRoute() {
    return { ok: true };
  }

  @Roles('admin')
  @Get('admin-only')
  adminOnly() {
    return { ok: true };
  }

  @Roles('alias')
  @Get('alias-only')
  aliasOnly() {
    return { ok: true };
  }

  @Get('any-role')
  anyRole() {
    return { ok: true };
  }
}

@Roles('alias')
@Controller('mail')
class MailProbeController {
  @Get('inbox')
  inbox() {
    return { ok: true };
  }
}

const handlerCalls: string[] = [];

@Controller('objects')
class ObjectProbeController {
  @IsolatedObject('message')
  @Get('messages/:id')
  message(@Param('id') id: string) {
    handlerCalls.push(id);
    return { ok: true, id };
  }

  // Vừa @Roles('alias') vừa @IsolatedObject: admin phải nhận 404 (IC-05), không phải 403.
  @Roles('alias')
  @IsolatedObject('message')
  @Get('mixed/:id')
  mixed(@Param('id') id: string) {
    handlerCalls.push(id);
    return { ok: true, id };
  }

  // Tên tham số của decorator không khớp tham số đường dẫn.
  @IsolatedObject('message', 'wrongName')
  @Get('mismatch/:id')
  mismatch(@Param('id') id: string) {
    handlerCalls.push(id);
    return { ok: true, id };
  }

  @IsolatedObject('file', 'fileId')
  @Get('files/:fileId')
  file(@Param('fileId') id: string) {
    handlerCalls.push(id);
    return { ok: true, id };
  }
}

interface Setup {
  reader?: SessionReader;
  lookup?: AliasObjectLookup;
  // Bỏ trống: dựng từ GuardsModule (danh sách guard và thứ tự xuất chính thức). Có giá trị: chỉ các guard liệt kê, để thử từng guard riêng.
  guards?: ('session' | 'roles' | 'isolation')[];
}

function probeModule({ reader, lookup, guards }: Setup): DynamicModule {
  const controllers = [ProbeController, MailProbeController, ObjectProbeController];
  const tokens = [
    ...(reader ? [{ provide: SESSION_READER, useValue: reader }] : []),
    ...(lookup ? [{ provide: ALIAS_OBJECT_LOOKUP, useValue: lookup }] : []),
  ];
  if (guards === undefined) return { module: class ProbeModule {}, controllers, imports: [GuardsModule.register({ providers: tokens })] };
  const guardClass = { session: SessionGuard, roles: RolesGuard, isolation: AliasIsolationGuard };
  return {
    module: class ProbeModule {},
    controllers,
    providers: [...tokens, ...guards.map((name) => ({ provide: APP_GUARD, useClass: guardClass[name] }))],
  };
}

const logChunks: string[] = [];
const logStream = new Writable({
  write(chunk, _encoding, done) {
    logChunks.push(String(chunk));
    done();
  },
});
const open: NestExpressApplication[] = [];

async function startApp(setup: Setup) {
  @Module({ imports: [probeModule(setup)] })
  class RootModule {}
  const app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false });
  app.useGlobalFilters(new HttpExceptionFilter(createLogger({ stream: logStream })));
  await app.listen(0, '127.0.0.1');
  open.push(app);
  return await app.getUrl();
}

afterEach(async () => {
  handlerCalls.length = 0;
  logChunks.length = 0;
  await Promise.all(open.splice(0).map((app) => app.close()));
});

interface Captured {
  status: number;
  headers: [string, string][];
  raw: string;
  json: { code?: string; message?: string; referenceId?: string };
}

async function get(base: string, path: string): Promise<Captured> {
  const response = await fetch(`${base}${path}`);
  const raw = await response.text();
  return {
    status: response.status,
    // date đổi theo giây; etag là băm của thân nên khác theo mã tham chiếu ngẫu nhiên (thân so riêng bằng withoutReferenceId).
    headers: [...response.headers.entries()].filter(([name]) => name !== 'date' && name !== 'etag').sort(),
    raw,
    json: JSON.parse(raw),
  };
}

// Mã tham chiếu là giá trị ngẫu nhiên riêng của từng phản hồi (SPEC-4/R-17); phần còn lại của thân phải trùng từng byte.
function withoutReferenceId(captured: Captured): string {
  return captured.raw.replaceAll(captured.json.referenceId as string, 'REFERENCE');
}

const OWNED_ID = '18f3a0c2b4d5e6f7';
const OTHER_ALIAS_ID = '18f3a0c2b4d5e6f8';
const MISSING_ID = '0000000000000000';
const MALFORMED_ID = '!!!';

function ownedOnly(owned: Set<string>) {
  const calls: { kind: string; aliasId: string; id: string }[] = [];
  const lookup: AliasObjectLookup = {
    async owns(kind, aliasId, id) {
      calls.push({ kind, aliasId, id });
      return owned.has(`${aliasId}:${id}`);
    },
  };
  return { lookup, calls };
}

describe('guard phiên (DSN-1/CMP-14)', () => {
  it('CMP-14: chưa có cổng đọc phiên thì mọi route không @Public() bị từ chối 401', async () => {
    const base = await startApp({});
    for (const path of ['/probe/protected', '/probe/any-role', '/probe/admin-only', '/mail/inbox', `/objects/messages/${OWNED_ID}`]) {
      const result = await get(base, path);
      expect(result.status, path).toBe(401);
      expect(result.json.code).toBe(ErrorCode.UNAUTHORIZED);
      expect(result.json.message).toContain(STANDARD_MESSAGE);
    }
    expect(handlerCalls).toEqual([]);
  });

  it('CMP-14: route gắn @Public() đi qua dù chưa có cổng đọc phiên', async () => {
    const base = await startApp({});
    const result = await get(base, '/probe/public');
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ ok: true });
  });

  it('CMP-14: cổng đọc phiên không trả phiên thì 401', async () => {
    const base = await startApp({ reader: { read: async () => null } });
    const result = await get(base, '/probe/protected');
    expect(result.status).toBe(401);
    expect(result.json.code).toBe(ErrorCode.UNAUTHORIZED);
  });

  it('CMP-14: phiên sai hình dạng (vai trò lạ, thiếu accountId) bị coi là không có phiên, 401', async () => {
    for (const bad of [{ accountId: 'x', role: 'root' }, { role: 'alias' }, { accountId: '', role: 'alias' }, 'alias', 42, {}]) {
      const base = await startApp({ reader: { read: async () => bad as unknown as Session } });
      const result = await get(base, '/probe/protected');
      expect(result.status, JSON.stringify(bad)).toBe(401);
    }
  });

  it('CMP-14: cổng đọc phiên ném lỗi thì từ chối (không cho qua) và không lộ chi tiết lỗi', async () => {
    const base = await startApp({
      reader: {
        read: async () => {
          throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2');
        },
      },
    });
    const result = await get(base, '/probe/protected');
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.raw).not.toMatch(/ECONNREFUSED|hunter2|10\.0\.0\.5/);
    expect(logChunks.join('')).not.toMatch(/ECONNREFUSED|hunter2|10\.0\.0\.5/);
    expect(logChunks.join('')).toContain(result.json.referenceId);
    expect(handlerCalls).toEqual([]);
  });

  it('CMP-14: phiên hợp lệ đi qua và handler đọc được phiên của request', async () => {
    const base = await startApp({ reader: { read: async () => ALIAS_A } });
    const result = await get(base, '/probe/protected');
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ ok: true, accountId: 'alias-a' });
  });

  it('CMP-14: cổng đọc phiên nhận chính request để tự lấy cookie, guard không đọc token nào khác', async () => {
    const seen: string[] = [];
    const base = await startApp({
      reader: {
        read: async (request) => {
          seen.push((request as { headers: Record<string, string> }).headers['x-probe'] ?? '');
          return null;
        },
      },
    });
    await fetch(`${base}/probe/protected`, { headers: { 'x-probe': 'marker', authorization: 'Bearer abc' } });
    expect(seen).toEqual(['marker']);
  });
});

describe('guard vai trò (DSN-1/CMP-14)', () => {
  it('CMP-14: @Roles("admin") cho admin qua, cho alias 403 FORBIDDEN', async () => {
    const asAdmin = await get(await startApp({ reader: { read: async () => ADMIN } }), '/probe/admin-only');
    expect(asAdmin.status).toBe(200);
    const asAlias = await get(await startApp({ reader: { read: async () => ALIAS_A } }), '/probe/admin-only');
    expect(asAlias.status).toBe(403);
    expect(asAlias.json.code).toBe(ErrorCode.FORBIDDEN);
  });

  it('CMP-14: @Roles("alias") (cả ở mức controller) cho alias qua, cho admin 403', async () => {
    for (const path of ['/probe/alias-only', '/mail/inbox']) {
      const asAlias = await get(await startApp({ reader: { read: async () => ALIAS_A } }), path);
      expect(asAlias.status, path).toBe(200);
      const asAdmin = await get(await startApp({ reader: { read: async () => ADMIN } }), path);
      expect(asAdmin.status, path).toBe(403);
      expect(asAdmin.json.code).toBe(ErrorCode.FORBIDDEN);
    }
  });

  it('CMP-14: route không gắn @Roles không giới hạn vai trò', async () => {
    for (const session of [ALIAS_A, ADMIN]) {
      const result = await get(await startApp({ reader: { read: async () => session } }), '/probe/any-role');
      expect(result.status).toBe(200);
    }
  });

  it('CMP-14: vai trò đọc lại ở mỗi request, không nhớ từ request trước', async () => {
    let current: Session = ADMIN;
    const base = await startApp({ reader: { read: async () => current } });
    expect((await get(base, '/probe/admin-only')).status).toBe(200);
    current = ALIAS_A;
    expect((await get(base, '/probe/admin-only')).status).toBe(403);
  });

  it('CMP-14: route có @Roles mà request không có phiên (guard phiên không chạy) thì 401, không cho qua', async () => {
    const base = await startApp({ guards: ['roles'] });
    const result = await get(base, '/probe/admin-only');
    expect(result.status).toBe(401);
    expect(result.json.code).toBe(ErrorCode.UNAUTHORIZED);
  });
});

describe('guard cô lập alias (DSN-1/RZ-90, DSN-1/IC-05)', () => {
  it('RZ-90: đối tượng của chính alias đi qua, handler chạy một lần với id đó', async () => {
    const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const result = await get(base, `/objects/messages/${OWNED_ID}`);
    expect(result.status).toBe(200);
    expect(handlerCalls).toEqual([OWNED_ID]);
    expect(calls).toEqual([{ kind: 'message', aliasId: 'alias-a', id: OWNED_ID }]);
  });

  it('RZ-90: tra theo alias của phiên server và loại đối tượng của decorator, tên tham số tuỳ chọn', async () => {
    const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const result = await get(base, `/objects/files/${OWNED_ID}`);
    expect(result.status).toBe(200);
    expect(calls).toEqual([{ kind: 'file', aliasId: 'alias-a', id: OWNED_ID }]);
  });

  it('RZ-90: không sở hữu, không tồn tại và id sai định dạng trả cùng status, header và thân 404', async () => {
    const { lookup } = ownedOnly(new Set([`alias-a:${OWNED_ID}`, `alias-b:${OTHER_ALIAS_ID}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const notOwned = await get(base, `/objects/messages/${OTHER_ALIAS_ID}`);
    const missing = await get(base, `/objects/messages/${MISSING_ID}`);
    const malformed = await get(base, `/objects/messages/${encodeURIComponent(MALFORMED_ID)}`);
    for (const result of [notOwned, missing, malformed]) {
      expect(result.status).toBe(404);
      expect(result.json.code).toBe(ErrorCode.NOT_FOUND);
    }
    expect(missing.headers).toEqual(notOwned.headers);
    expect(malformed.headers).toEqual(notOwned.headers);
    expect(withoutReferenceId(missing)).toBe(withoutReferenceId(notOwned));
    expect(withoutReferenceId(malformed)).toBe(withoutReferenceId(notOwned));
    expect(handlerCalls).toEqual([]);
  });

  it('RZ-90: không bao giờ 403 và thân không chứa id, loại đối tượng hay tên alias khác', async () => {
    const { lookup } = ownedOnly(new Set([`alias-b:${OTHER_ALIAS_ID}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const result = await get(base, `/objects/files/${OTHER_ALIAS_ID}`);
    expect(result.status).not.toBe(403);
    expect(result.raw).not.toContain(OTHER_ALIAS_ID);
    expect(result.raw).not.toContain('alias-b');
    expect(result.raw).not.toContain('file');
  });

  it('IC-05: id dài quá mức được trả 404 như id sai định dạng mà không gọi tra cứu', async () => {
    const { lookup, calls } = ownedOnly(new Set());
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const reference = await get(base, `/objects/messages/${MISSING_ID}`);
    const huge = await get(base, `/objects/messages/${'a'.repeat(5000)}`);
    expect(huge.status).toBe(404);
    expect(huge.headers).toEqual(reference.headers);
    expect(withoutReferenceId(huge)).toBe(withoutReferenceId(reference));
    expect(calls.map((call) => call.id)).toEqual([MISSING_ID]);
  });

  it('IC-05: phiên admin (không có hộp thư) qua guard cô lập cũng nhận cùng 404', async () => {
    const { lookup, calls } = ownedOnly(new Set([`admin-1:${OWNED_ID}`]));
    const base = await startApp({ reader: { read: async () => ADMIN }, lookup, guards: ['session', 'isolation'] });
    const result = await get(base, `/objects/messages/${OWNED_ID}`);
    expect(result.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('RZ-90: thiếu cổng tra cứu sở hữu thì từ chối (không cho qua), handler không chạy', async () => {
    const base = await startApp({ reader: { read: async () => ALIAS_A } });
    const result = await get(base, `/objects/messages/${OWNED_ID}`);
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(handlerCalls).toEqual([]);
  });

  it('RZ-90: tra cứu ném lỗi thì từ chối và không lộ chi tiết lỗi', async () => {
    const lookup: AliasObjectLookup = {
      async owns() {
        throw new Error(`relation "alias_message_state" does not exist ECONNREFUSED password=hunter2 id=${OWNED_ID}`);
      },
    };
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const result = await get(base, `/objects/messages/${OWNED_ID}`);
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.raw).not.toMatch(/alias_message_state|hunter2/);
    const log = logChunks.join('');
    expect(log).toContain(result.json.referenceId);
    for (const secret of ['hunter2', 'ECONNREFUSED', OWNED_ID, 'alias_message_state']) expect(log, secret).not.toContain(secret);
    expect(handlerCalls).toEqual([]);
  });

  it('RZ-90: route không gắn @IsolatedObject không bị guard cô lập chặn', async () => {
    const { lookup, calls } = ownedOnly(new Set());
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    expect((await get(base, '/probe/any-role')).status).toBe(200);
    expect(calls).toEqual([]);
  });

  it('RZ-90: cổng tra trả giá trị khác true (1, {}, "true") thì từ chối 404, handler không chạy', async () => {
    for (const truthy of [1, {}, 'true', [true]]) {
      const lookup = { owns: async () => truthy } as unknown as AliasObjectLookup;
      const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
      const result = await get(base, `/objects/messages/${OWNED_ID}`);
      expect(result.status, JSON.stringify(truthy)).toBe(404);
    }
    expect(handlerCalls).toEqual([]);
  });

  it('IC-05: tên param của decorator không khớp route thì 404 an toàn, không gọi tra cứu, handler không chạy', async () => {
    const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const result = await get(base, `/objects/mismatch/${OWNED_ID}`);
    expect(result.status).toBe(404);
    expect(result.json.code).toBe(ErrorCode.NOT_FOUND);
    expect(calls).toEqual([]);
    expect(handlerCalls).toEqual([]);
  });

  it('IC-05: id dài đúng 256 ký tự được tra, 257 ký tự bị 404 mà không tra', async () => {
    const id256 = 'a'.repeat(256);
    const { lookup, calls } = ownedOnly(new Set([`alias-a:${id256}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    expect((await get(base, `/objects/messages/${id256}`)).status).toBe(200);
    expect((await get(base, `/objects/messages/${'a'.repeat(257)}`)).status).toBe(404);
    expect(calls.map((call) => call.id)).toEqual([id256]);
  });

  it('RZ-90: app chỉ có guard cô lập, không có phiên trên request, thì 401 và không tra cứu', async () => {
    const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
    const base = await startApp({ lookup, guards: ['isolation'] });
    const result = await get(base, `/objects/messages/${OWNED_ID}`);
    expect(result.status).toBe(401);
    expect(result.json.code).toBe(ErrorCode.UNAUTHORIZED);
    expect(calls).toEqual([]);
    expect(handlerCalls).toEqual([]);
  });

  it('IC-05: lỗi NotFound là một dạng duy nhất, mỗi lần tạo cùng code, status và details', () => {
    const first = aliasObjectNotFound();
    const second = aliasObjectNotFound();
    expect(first).not.toBe(second);
    expect(first.getStatus()).toBe(404);
    expect(first.code).toBe(ErrorCode.NOT_FOUND);
    expect(first.details).toBeUndefined();
    expect([second.getStatus(), second.code, second.details]).toEqual([first.getStatus(), first.code, first.details]);
  });
});

describe('GuardsModule: thứ tự guard xuất chính thức (DSN-1/RZ-06, RZ-16, RZ-90, IC-05)', () => {
  it('IC-05: admin vào route vừa @Roles("alias") vừa @IsolatedObject nhận 404 cùng thân như id không tồn tại, không phải 403', async () => {
    const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
    const adminBase = await startApp({ reader: { read: async () => ADMIN }, lookup });
    const asAdmin = await get(adminBase, `/objects/mixed/${OWNED_ID}`);
    const aliasBase = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    const missing = await get(aliasBase, `/objects/mixed/${MISSING_ID}`);
    expect(asAdmin.status).toBe(404);
    expect(asAdmin.json.code).toBe(ErrorCode.NOT_FOUND);
    expect(asAdmin.headers).toEqual(missing.headers);
    expect(withoutReferenceId(asAdmin)).toBe(withoutReferenceId(missing));
    expect(calls.map((call) => call.aliasId)).toEqual(['alias-a']);
    expect(handlerCalls).toEqual([]);
  });

  it('IC-05: alias sở hữu đi qua cả ba guard trên route vừa @Roles("alias") vừa @IsolatedObject', async () => {
    const { lookup } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
    const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
    expect((await get(base, `/objects/mixed/${OWNED_ID}`)).status).toBe(200);
  });

  it('RZ-16: route @Roles("alias") không có @IsolatedObject, admin vẫn nhận 403', async () => {
    const { lookup } = ownedOnly(new Set());
    const base = await startApp({ reader: { read: async () => ADMIN }, lookup });
    for (const path of ['/probe/alias-only', '/mail/inbox']) {
      const result = await get(base, path);
      expect(result.status, path).toBe(403);
      expect(result.json.code).toBe(ErrorCode.FORBIDDEN);
    }
  });

  it('RZ-06: GuardsModule mặc định bảo vệ mọi route (không có cổng đọc phiên thì 401), chỉ @Public() được miễn', async () => {
    const base = await startApp({});
    expect((await get(base, '/probe/any-role')).status).toBe(401);
    expect((await get(base, `/objects/mixed/${OWNED_ID}`)).status).toBe(401);
    expect((await get(base, '/probe/public')).status).toBe(200);
  });
});
