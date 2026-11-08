import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { AccountsController } from '../../src/accounts/accounts.controller';
import { AdminRoleController } from '../../src/accounts/admin-role.controller';
import { AdminsController } from '../../src/accounts/admins.controller';
import { AliasesController } from '../../src/accounts/aliases.controller';
import { AnnouncementsController } from '../../src/accounts/announcements/announcements.controller';
import { LINKED_MAILBOX_UNUSABLE, LinkedMailboxChecker, type LinkedMailboxReason } from '../../src/accounts/announcements/linked-mailbox.checker';
import { LinkedMailboxStartup } from '../../src/accounts/announcements/linked-mailbox.startup';
import { TemporaryPasswordController } from '../../src/accounts/temporary-password.controller';
import type { AppConfig } from '../../src/common/config/config.schema';
import { AppError } from '../../src/common/errors/error-codes';
import type { DirectoryUser } from '../../src/google/directory.client';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GoogleNotFoundError } from '../../src/google/google-errors';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';

// PLAN-3/TK-22, SPEC-2/DF-09, SPEC-2/R-15, SPEC-2/R-17, DSN-1/DM-23, DSN-1/RZ-36: hộp thư liên kết của admin đọc từ cấu hình và được kiểm lúc
// khởi động và mỗi lần gửi. Google và DB là bản giả trong bộ nhớ; cổng mạo danh là bản thật.
const DIRECTORY_ADMIN = 'directory.admin@inapps.net';
const PROBE = 'probe@inapps.net';
const HUB = 'hub1@inapps.net';
const ALIAS = 'chi@inapps.net';
const AN = 'an.admin@inapps.net';
const LAN_ADMIN = 'lan.admin@inapps.net';
const LAN = 'lan@inapps.net';

interface World {
  linked: Record<string, string>;
  hubs: string[];
  aliases: string[];
  // Hộp thư nhân viên có trong Directory (địa chỉ chính, thường).
  staff: Map<string, Partial<DirectoryUser>>;
  tokenFails: Set<string>;
}

function setup(partial: Partial<World> = {}) {
  const world: World = { linked: {}, hubs: [HUB], aliases: [ALIAS], staff: new Map(), tokenFails: new Set(), ...partial };
  const config = { google: { linked_mailboxes: world.linked, probe_mailboxes: [PROBE] } } as unknown as AppConfig;
  const pool = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const wanted = String(params[0]);
      if (/FROM hub/i.test(sql)) return { rows: world.hubs.filter((a) => a.toLowerCase() === wanted).map((address) => ({ address })) };
      if (/FROM account/i.test(sql)) return { rows: world.aliases.filter((a) => a.toLowerCase() === wanted).map((address) => ({ address })) };
      throw new Error(`unexpected sql ${sql}`);
    }),
  };
  const directory = {
    getUser: vi.fn(async (_flow: string, key: string): Promise<DirectoryUser> => {
      const user = world.staff.get(key.toLowerCase());
      if (user === undefined) throw new GoogleNotFoundError({ status: 404, reason: 'notFound' });
      return { id: 'u', primaryEmail: key.toLowerCase(), isMailboxSetup: true, suspended: false, ...user };
    }),
  };
  const logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
  const gate = new ImpersonationGate({
    logger: logger as never,
    hubAddresses: () => world.hubs,
    directoryAdmin: DIRECTORY_ADMIN,
    probeMailboxes: [PROBE],
    linkedMailboxes: Object.values(world.linked),
  });
  const tokens = {
    getToken: vi.fn(async (request: { subject: string }) => {
      if (world.tokenFails.has(request.subject.toLowerCase())) throw new Error('token refused');
      return 'token';
    }),
  };
  const auth = new GoogleAuthService(gate, tokens as unknown as TokenProvider);
  const checker = new LinkedMailboxChecker(config, pool as never, directory as never, auth);
  return { world, config, pool, directory, logger, gate, tokens, auth, checker };
}

const reasonOf = async (promise: Promise<unknown>): Promise<{ reason: LinkedMailboxReason; fix: string }> => {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  const appError = error as AppError;
  expect(appError.code).toBe(LINKED_MAILBOX_UNUSABLE);
  return appError.details as { reason: LinkedMailboxReason; fix: string };
};

describe('hộp thư liên kết của admin (SPEC-2/R-17, SPEC-2/R-15, SPEC-2/DF-09)', () => {
  it('SPEC-2/AC-53 admin không có hộp thư liên kết: gửi bị từ chối với lý do và cách sửa, không lấy token của hub', async () => {
    const { checker, tokens } = setup({ linked: {} });
    const details = await reasonOf(checker.assertSendable(AN));
    expect(details.reason).toBe('not_configured');
    expect(details.fix).toContain('LINKED_MAILBOXES');
    expect(tokens.getToken).not.toHaveBeenCalled();
    // Một admin khác có hộp thư liên kết không làm admin này có.
    const other = setup({ linked: { [LAN_ADMIN]: LAN }, staff: new Map([[LAN, {}]]) });
    expect((await reasonOf(other.checker.assertSendable(AN))).reason).toBe('not_configured');
  });

  it('SPEC-2/AC-111 "lan.admin@inapps.net" được cấp trong luồng gửi thông báo, bị từ chối và ghi log trong luồng thêm hub', async () => {
    const { checker, auth, logger, tokens } = setup({ linked: { [AN]: LAN_ADMIN }, staff: new Map([[LAN_ADMIN, {}]]) });
    await expect(checker.assertSendable(AN)).resolves.toBe(LAN_ADMIN);
    expect(tokens.getToken).toHaveBeenCalledWith(expect.objectContaining({ subject: LAN_ADMIN }));
    const scope = 'https://www.googleapis.com/auth/gmail.send';
    await expect(auth.getAccessToken({ flow: GOOGLE_FLOW.linked_mailbox, mailbox: LAN_ADMIN, scope })).resolves.toBe('token');
    tokens.getToken.mockClear();
    await expect(auth.getAccessToken({ flow: GOOGLE_FLOW.candidate_hub, mailbox: LAN_ADMIN, scope })).rejects.toMatchObject({ code: 'impersonation_denied' });
    expect(tokens.getToken).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ flow: 'candidate_hub' }), 'Impersonation request refused');
  });

  it('SPEC-2/AC-113 không route nào đặt hay sửa hộp thư liên kết; giá trị luôn là giá trị trong cấu hình', async () => {
    const controllers = [AccountsController, AdminRoleController, AdminsController, AliasesController, AnnouncementsController, TemporaryPasswordController];
    for (const controller of controllers) {
      for (const name of Object.getOwnPropertyNames(controller.prototype).filter((n) => n !== 'constructor')) {
        const handler = (controller.prototype as unknown as Record<string, unknown>)[name] as object;
        if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
        expect([RequestMethod.PUT, RequestMethod.PATCH]).not.toContain(Reflect.getMetadata(METHOD_METADATA, handler));
      }
    }
    // Không có trường nào của DTO route tên hộp thư liên kết, và checker chỉ đọc cấu hình: gọi nhiều lần vẫn ra giá trị cấu hình.
    const { checker, world } = setup({ linked: { [AN]: LAN_ADMIN }, staff: new Map([[LAN_ADMIN, {}]]) });
    await expect(checker.assertSendable(AN)).resolves.toBe(LAN_ADMIN);
    expect(world.linked).toEqual({ [AN]: LAN_ADMIN });
    expect(Object.getOwnPropertyNames(LinkedMailboxChecker.prototype).filter((n) => /^(set|update|save|put)/i.test(n))).toEqual([]);
  });

  it('SPEC-2/AC-140 hộp thư liên kết là hub "hub1@inapps.net": lúc khởi động báo không đạt, lần gửi bị từ chối, không thư nào gửi', async () => {
    const { checker, logger, world } = setup({ linked: { [AN]: HUB }, staff: new Map([[HUB, {}]]) });
    const startup = new LinkedMailboxStartup(checker, logger as never);
    await startup.run();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ reason: 'is_hub' }), expect.stringContaining('Linked mailbox'));
    const details = await reasonOf(checker.assertSendable(AN));
    expect(details.reason).toBe('is_hub');
    expect(details.fix).toContain('LINKED_MAILBOXES');
    expect(world.hubs).toContain(HUB);
  });

  it('SPEC-2/AC-141 alias "chi@inapps.net" rồi hộp thư kiểm tra "probe@inapps.net": mỗi lần bị từ chối với lý do và cách sửa', async () => {
    const asAlias = setup({ linked: { [AN]: ALIAS }, staff: new Map([[ALIAS, {}]]) });
    const first = await reasonOf(asAlias.checker.assertSendable(AN));
    expect(first.reason).toBe('is_alias');
    expect(first.fix.length).toBeGreaterThan(0);
    expect(asAlias.tokens.getToken).not.toHaveBeenCalled();
    const asProbe = setup({ linked: { [AN]: PROBE }, staff: new Map([[PROBE, {}]]) });
    const second = await reasonOf(asProbe.checker.assertSendable(AN));
    expect(second.reason).toBe('is_probe');
    expect(second.fix.length).toBeGreaterThan(0);
    expect(asProbe.tokens.getToken).not.toHaveBeenCalled();
    // Alias của Google (users.get trả user có địa chỉ chính khác) cũng là alias.
    const google = setup({ linked: { [AN]: 'other@inapps.net' }, staff: new Map([['other@inapps.net', { primaryEmail: 'main@inapps.net' }]]) });
    expect((await reasonOf(google.checker.assertSendable(AN))).reason).toBe('is_alias');
  });

  it('SPEC-2/AC-142 "lan@inapps.net" đạt lúc khởi động rồi bị gỡ licence: lần gửi sau bị từ chối với lý do và cách sửa', async () => {
    const { checker, logger, world } = setup({ linked: { [AN]: LAN }, staff: new Map([[LAN, {}]]) });
    await new LinkedMailboxStartup(checker, logger as never).run();
    expect(logger.warn).not.toHaveBeenCalled();
    await expect(checker.assertSendable(AN)).resolves.toBe(LAN);
    world.staff.set(LAN, { isMailboxSetup: false });
    const details = await reasonOf(checker.assertSendable(AN));
    expect(details.reason).toBe('no_licence');
    expect(details.fix.length).toBeGreaterThan(0);
    // Hộp thư bị xóa hẳn khỏi Directory, bị khóa, hay app không mạo danh được: mỗi trường hợp một lý do riêng.
    world.staff.delete(LAN);
    expect((await reasonOf(checker.assertSendable(AN))).reason).toBe('not_staff_mailbox');
    world.staff.set(LAN, { suspended: true });
    expect((await reasonOf(checker.assertSendable(AN))).reason).toBe('no_licence');
    world.staff.set(LAN, {});
    world.tokenFails.add(LAN);
    expect((await reasonOf(checker.assertSendable(AN))).reason).toBe('not_impersonable');
  });

  it('SPEC-2/AC-140 lỗi Google khi kiểm không làm sập khởi động: báo qua log, lần gửi bị từ chối', async () => {
    const { checker, logger, directory } = setup({ linked: { [AN]: LAN } });
    directory.getUser.mockRejectedValue(new Error('network'));
    await expect(new LinkedMailboxStartup(checker, logger as never).run()).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ reason: 'directory_unavailable' }), expect.any(String));
    expect((await reasonOf(checker.assertSendable(AN))).reason).toBe('directory_unavailable');
  });
  it('SPEC-6/AC-110 admin không có hộp thư liên kết gửi được: xác nhận bị từ chối LINKED_MAILBOX_UNUSABLE với HTTP 422 (DSN-1/API-56), không lấy token', async () => {
    const { checker, tokens } = setup({ linked: {} });
    const error = await checker.assertSendable(AN).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(LINKED_MAILBOX_UNUSABLE);
    expect((error as AppError).getStatus()).toBe(422);
    expect(tokens.getToken).not.toHaveBeenCalled();
  });
});
