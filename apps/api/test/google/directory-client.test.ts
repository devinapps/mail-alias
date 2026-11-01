import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import {
  GoogleApiError,
  GoogleBadRequestError,
  GoogleConflictError,
  GoogleForbiddenError,
  GoogleNotFoundError,
  GoogleRateLimitError,
  GoogleUnavailableError,
} from '../../src/google/google-errors';
import { GoogleAuthService, type GoogleAccessRequest } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GoogleModule } from '../../src/google/google.module';
import { ImpersonationDeniedError, ImpersonationGate } from '../../src/google/impersonation-gate';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { TokenProvider } from '../../src/google/token-provider';
import { testAddress } from '../support/accounts';
import { FakeClock, FakeGoogle } from '../support/fake-google';

// PLAN-3/TK-06, DSN-1/CMP-05, DSN-1/IC-03, DSN-1/IC-06, DSN-1/RZ-36: client Directory, Groups Settings và Gmail send-as,
// chạy qua HTTP thật tới máy chủ Google giả (test/support/fake-google.ts).
const ADMIN = testAddress('dir-admin');
const HUB = testAddress('hub-1');
const OTHER_HUB = testAddress('hub-2');
const ALIAS = testAddress('alias-a');
const GROUP = testAddress('grp-a');
const OUTSIDE = testAddress('outside');
const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const FLOW = GOOGLE_FLOW.hub;
const HUB_REF = { flow: FLOW, mailbox: HUB } as const;

// Nguồn token thay thế: mỗi lần xin trả một token mới và ghi lại yêu cầu, để kiểm scope, hộp thư và việc client giữ token.
class RotatingTokens {
  readonly requests: GoogleAccessRequest[] = [];
  private issued = 0;

  async getAccessToken(request: GoogleAccessRequest): Promise<string> {
    this.requests.push(request);
    this.issued += 1;
    return `rotating-token-${this.issued}`;
  }
}

const PREFIX = '/admin/directory/v1';

describe('client Directory, Groups Settings và send-as (PLAN-3/TK-06)', () => {
  const clock = new FakeClock();
  const fake = new FakeGoogle({ clock });
  let tokens: RotatingTokens;
  let directory: DirectoryClient;
  let sendAs: GmailSendAsClient;

  const makeDirectory = (auth: Pick<GoogleAuthService, 'getAccessToken'>, directoryAdmin = ADMIN) =>
    new DirectoryClient(auth, { directoryAdmin, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.propagationMs = 0;
    tokens = new RotatingTokens();
    directory = makeDirectory(tokens);
    sendAs = new GmailSendAsClient(tokens, { baseUrl: fake.baseUrl });
  });

  describe('cổng mạo danh chạy trước máy chủ (DSN-1/RZ-36)', () => {
    // Chuỗi thật: ImpersonationGate + TokenProvider với nguồn token giả; chỉ máy chủ Google là giả.
    const chain = (directoryAdmin: string) => {
      const logger = createLogger();
      const gate = new ImpersonationGate({ logger, hubAddresses: () => [HUB], directoryAdmin, probeMailboxes: [], linkedMailboxes: [] });
      const tokenFetch: typeof fetch = async (input) =>
        String(input).endsWith(':signJwt') ? Response.json({ signedJwt: 'jwt' }) : Response.json({ access_token: 'chain-token', expires_in: 3600 });
      const provider = new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'federated', logger, fetch: tokenFetch });
      return new GoogleAuthService(gate, provider);
    };

    it('mọi hàm Directory và Groups Settings gọi dưới địa chỉ ngoài danh sách bị từ chối nguyên vẹn, 0 lời gọi tới máy chủ giả', async () => {
      const rogue = makeDirectory(chain(ADMIN), OUTSIDE);
      const calls: Promise<unknown>[] = [
        rogue.getUser(FLOW, ALIAS),
        rogue.listUserAliases(FLOW, ALIAS),
        rogue.getGroup(FLOW, GROUP),
        rogue.insertGroup(FLOW, { email: GROUP, name: 'Nhom' }),
        rogue.deleteGroup(FLOW, GROUP),
        rogue.listGroups(FLOW, { userKey: HUB }),
        rogue.listMembers(FLOW, GROUP),
        rogue.insertMember(FLOW, GROUP, { email: HUB }),
        rogue.deleteMember(FLOW, GROUP, HUB),
        rogue.getGroupSettings(FLOW, GROUP),
        rogue.updateGroupSettings(FLOW, GROUP, { isArchived: 'true' }),
      ];
      for (const result of await Promise.allSettled(calls)) {
        expect(result.status).toBe('rejected');
        expect((result as PromiseRejectedResult).reason).toBeInstanceOf(ImpersonationDeniedError);
      }
      expect(fake.callCount()).toBe(0);
    });

    it('send-as qua hộp thư ngoài danh sách bị từ chối trước máy chủ giả; qua hub của môi trường thì tới máy chủ', async () => {
      fake.addMailbox(HUB);
      const client = new GmailSendAsClient(chain(ADMIN), { baseUrl: fake.baseUrl });

      await expect(client.getSendAs({ flow: FLOW, mailbox: OUTSIDE }, ALIAS)).rejects.toBeInstanceOf(ImpersonationDeniedError);
      expect(fake.callCount()).toBe(0);

      await expect(client.getSendAs(HUB_REF, HUB)).resolves.toMatchObject({ sendAsEmail: HUB });
      expect(fake.callCount()).toBe(1);
      expect(fake.calls[0]!.authorization).toBe('Bearer chain-token');
    });

    it('Directory gọi dưới admin directory của cấu hình ở mọi luồng và tới máy chủ với token đã qua cổng', async () => {
      fake.addUser(ALIAS);
      const client = makeDirectory(chain(ADMIN));
      await expect(client.getUser(GOOGLE_FLOW.conversion, ALIAS)).resolves.toMatchObject({ primaryEmail: ALIAS });
      expect(fake.calls.map((call) => call.authorization)).toEqual(['Bearer chain-token']);
    });
  });

  describe('token theo scope, không giữ token (DSN-1/IC-03)', () => {
    it('mỗi hàm xin token mới với đúng scope, luồng và hộp thư mạo danh', async () => {
      fake.addUser(ALIAS);
      fake.addGroup(GROUP, { members: [HUB] });
      fake.addMailbox(HUB);
      const run: [() => Promise<unknown>, string][] = [
        [() => directory.getUser(FLOW, ALIAS), GOOGLE_SCOPES.directory_user_readonly],
        [() => directory.listUserAliases(FLOW, ALIAS), GOOGLE_SCOPES.directory_user_readonly],
        [() => directory.getGroup(FLOW, GROUP), GOOGLE_SCOPES.directory_group],
        [() => directory.listGroups(FLOW, { userKey: HUB }), GOOGLE_SCOPES.directory_group],
        [() => directory.listMembers(FLOW, GROUP), GOOGLE_SCOPES.directory_group],
        [() => directory.insertMember(FLOW, GROUP, { email: OTHER_HUB }), GOOGLE_SCOPES.directory_group],
        [() => directory.deleteMember(FLOW, GROUP, OTHER_HUB), GOOGLE_SCOPES.directory_group],
        [() => directory.insertGroup(FLOW, { email: OUTSIDE, name: 'Nhom ngoai' }), GOOGLE_SCOPES.directory_group],
        [() => directory.deleteGroup(FLOW, OUTSIDE), GOOGLE_SCOPES.directory_group],
        [() => directory.getGroupSettings(FLOW, GROUP), GOOGLE_SCOPES.groups_settings],
        [() => directory.updateGroupSettings(FLOW, GROUP, { isArchived: 'true' }), GOOGLE_SCOPES.groups_settings],
      ];
      for (const [call] of run) await call();
      expect(tokens.requests.map((request) => request.scope)).toEqual(run.map(([, scope]) => scope));
      expect(tokens.requests.every((request) => request.mailbox === ADMIN && request.flow === FLOW)).toBe(true);

      tokens.requests.length = 0;
      await sendAs.getSendAs(HUB_REF, HUB);
      expect(tokens.requests).toEqual([{ flow: FLOW, mailbox: HUB, scope: GOOGLE_SCOPES.gmail_modify }]);

      // Mỗi lời gọi một token riêng, không dùng lại token của lời gọi trước.
      expect(fake.calls.map((call) => call.authorization)).toEqual(
        Array.from({ length: fake.calls.length }, (_, index) => `Bearer rotating-token-${index + 1}`),
      );
    });

    it('trả lời thành công hay lỗi đều không để token hay Authorization trong đối tượng client hay lỗi', async () => {
      fake.addGroup(GROUP);
      fake.failNext('groups.get', { status: 500 });
      const error = await directory.getGroup(FLOW, GROUP).catch((e: unknown) => e);
      await directory.getGroup(FLOW, GROUP);
      const dump = JSON.stringify([Object.entries(directory), Object.entries(error as object), (error as Error).message, (error as Error).stack]);
      expect(dump).not.toContain('rotating-token');
      expect(dump).not.toMatch(/authorization/i);
    });
  });

  describe('Directory: users.get, users.aliases, groups, members (DSN-1/RZ-24, RZ-26, RZ-30, RZ-33)', () => {
    it('users.get trả hồ sơ theo địa chỉ chính hoặc alias, và 404 có tên khi không có', async () => {
      fake.addUser(HUB, { isAdmin: false, isMailboxSetup: true });
      fake.addUserAlias(HUB, ALIAS);

      await expect(directory.getUser(FLOW, HUB)).resolves.toMatchObject({ primaryEmail: HUB, isAdmin: false, isMailboxSetup: true });
      await expect(directory.getUser(FLOW, ALIAS)).resolves.toMatchObject({ primaryEmail: HUB });
      expect(fake.calls[0]).toMatchObject({ method: 'GET', path: `${PREFIX}/users/${encodeURIComponent(HUB)}` });
      await expect(directory.getUser(FLOW, OUTSIDE)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('users.aliases liệt kê alias của user, rỗng khi chưa có', async () => {
      fake.addUser(HUB);
      await expect(directory.listUserAliases(FLOW, HUB)).resolves.toEqual([]);
      fake.addUserAlias(HUB, ALIAS);
      await expect(directory.listUserAliases(FLOW, HUB)).resolves.toEqual([{ alias: ALIAS, primaryEmail: HUB }]);
      await expect(directory.listUserAliases(FLOW, OUTSIDE)).rejects.toBeInstanceOf(GoogleNotFoundError);
      expect(fake.calls[0]).toMatchObject({ method: 'GET', path: `${PREFIX}/users/${encodeURIComponent(HUB)}/aliases` });
    });

    it('groups.insert, members.insert, members.list, members.delete, groups.delete đi đúng đường và thay đổi máy chủ', async () => {
      const group = await directory.insertGroup(FLOW, { email: GROUP, name: 'Nhom A' });
      expect(group).toMatchObject({ email: GROUP, name: 'Nhom A' });
      expect(fake.calls[0]).toMatchObject({ method: 'POST', path: `${PREFIX}/groups`, body: { email: GROUP, name: 'Nhom A' } });

      await directory.insertMember(FLOW, GROUP, { email: HUB });
      expect(fake.calls[1]).toMatchObject({ method: 'POST', path: `${PREFIX}/groups/${encodeURIComponent(GROUP)}/members`, body: { email: HUB, role: 'MEMBER' } });
      await expect(directory.listMembers(FLOW, GROUP)).resolves.toEqual([expect.objectContaining({ email: HUB, role: 'MEMBER' })]);

      await expect(directory.deleteMember(FLOW, GROUP, HUB)).resolves.toBeUndefined();
      expect(fake.calls[3]).toMatchObject({ method: 'DELETE', path: `${PREFIX}/groups/${encodeURIComponent(GROUP)}/members/${encodeURIComponent(HUB)}` });
      expect(fake.membersOf(GROUP)).toEqual([]);

      await expect(directory.deleteGroup(FLOW, GROUP)).resolves.toBeUndefined();
      expect(fake.calls[4]).toMatchObject({ method: 'DELETE', path: `${PREFIX}/groups/${encodeURIComponent(GROUP)}` });
      expect(fake.hasGroup(GROUP)).toBe(false);
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('groups.list và members.list đọc đủ mọi trang', async () => {
      const groups = Array.from({ length: 5 }, (_, index) => testAddress(`g${index}`));
      for (const email of groups) fake.addGroup(email, { members: [HUB] });
      fake.addGroup(testAddress('g-khac'), { members: [OTHER_HUB] });
      const small = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl, pageSize: 2 });

      const listed = await small.listGroups(FLOW, { userKey: HUB });
      expect(listed.map((group) => group.email).sort()).toEqual([...groups].sort());
      expect(fake.callCount('groups.list')).toBe(3);
      expect(fake.calls[0]!.path).toContain(`userKey=${encodeURIComponent(HUB)}`);
      expect(fake.calls[0]!.path).toContain('maxResults=2');

      fake.addGroup(GROUP, { members: [HUB, OTHER_HUB, ALIAS, OUTSIDE, ADMIN] });
      const members = await small.listMembers(FLOW, GROUP);
      expect(members).toHaveLength(5);
      expect(fake.callCount('members.list')).toBe(3);
    });

    it('khóa có ký tự phá đường dẫn bị mã hóa trong một đoạn đường dẫn, khóa rỗng bị từ chối trước khi gọi', async () => {
      await expect(directory.getUser(FLOW, 'a/../b?x=1')).rejects.toBeInstanceOf(GoogleNotFoundError);
      expect(fake.calls[0]!.path).toBe(`${PREFIX}/users/${encodeURIComponent('a/../b?x=1')}`);

      fake.calls.length = 0;
      tokens.requests.length = 0;
      await expect(directory.getUser(FLOW, '')).rejects.toBeInstanceOf(RangeError);
      await expect(directory.getGroup(FLOW, '  ')).rejects.toBeInstanceOf(RangeError);
      await expect(directory.listGroups(FLOW, {})).rejects.toBeInstanceOf(RangeError);
      expect(fake.callCount()).toBe(0);
      expect(tokens.requests).toEqual([]);
    });
  });

  describe('Groups Settings (DSN-1/RZ-26)', () => {
    it('đọc và cập nhật settings của group với alt=json, đọc lại thấy giá trị mới', async () => {
      fake.addGroup(GROUP);
      const settings = { whoCanPostMessage: 'ANYONE_CAN_POST', whoCanJoin: 'INVITED_CAN_JOIN', allowExternalMembers: 'false', messageModerationLevel: 'MODERATE_NONE', isArchived: 'true' };

      await directory.updateGroupSettings(FLOW, GROUP, settings);
      expect(fake.calls[0]).toMatchObject({ method: 'PUT', body: settings });
      expect(fake.calls[0]!.path).toBe(`/groups/v1/groups/${encodeURIComponent(GROUP)}?alt=json`);
      await expect(directory.getGroupSettings(FLOW, GROUP)).resolves.toMatchObject(settings);
      expect(fake.calls[1]).toMatchObject({ method: 'GET', path: `/groups/v1/groups/${encodeURIComponent(GROUP)}?alt=json` });
      await expect(directory.getGroupSettings(FLOW, OUTSIDE)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });
  });

  describe('Gmail send-as (DSN-1/RZ-27, RZ-30)', () => {
    it('getSendAs trả bản ghi send-as của hub qua users/me, 404 có tên khi chưa có', async () => {
      fake.addMailbox(HUB, { token: 'rotating-token-1', sendAs: [{ sendAsEmail: ALIAS, displayName: 'Alias A', verificationStatus: 'accepted' }] });

      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).resolves.toMatchObject({ sendAsEmail: ALIAS, displayName: 'Alias A' });
      expect(fake.calls[0]).toMatchObject({ method: 'GET', path: `/gmail/v1/users/me/settings/sendAs/${encodeURIComponent(ALIAS)}` });
      await expect(sendAs.getSendAs(HUB_REF, OUTSIDE)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });
  });

  describe('dịch lỗi Google sang lỗi có tên (DSN-1/CMP-05, IC-06)', () => {
    it('404, 409, 429, 403, 400, 5xx thành lớp lỗi riêng, mang status, reason và Retry-After', async () => {
      fake.addGroup(GROUP);
      const cases: [Parameters<typeof fake.failNext>[1], new (...args: never[]) => GoogleApiError, number, string][] = [
        [{ status: 404 }, GoogleNotFoundError, 404, 'notFound'],
        [{ status: 409 }, GoogleConflictError, 409, 'duplicate'],
        [{ status: 429, retryAfterSeconds: 7 }, GoogleRateLimitError, 429, 'rateLimitExceeded'],
        [{ status: 403, reason: 'userRateLimitExceeded' }, GoogleRateLimitError, 403, 'userRateLimitExceeded'],
        [{ status: 403 }, GoogleForbiddenError, 403, 'forbidden'],
        [{ status: 401 }, GoogleForbiddenError, 401, 'authError'],
        [{ status: 400 }, GoogleBadRequestError, 400, 'invalid'],
        [{ status: 500 }, GoogleUnavailableError, 500, 'backendError'],
        [{ status: 503 }, GoogleUnavailableError, 503, 'backendError'],
      ];
      for (const [step, ErrorClass, status, reason] of cases) {
        fake.failNext('groups.get', step!);
        const error = await directory.getGroup(FLOW, GROUP).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ErrorClass);
        expect(error).toBeInstanceOf(GoogleApiError);
        expect(error).toMatchObject({ status, reason });
        // Lớp client không phân loại lỗi hub (DSN-1/RZ-87): không có trường hub, không phải lỗi cổng mạo danh.
        expect(Object.keys(error as object)).not.toContain('hub');
        expect(error).not.toBeInstanceOf(ImpersonationDeniedError);
      }
      fake.failNext('groups.get', { status: 429, retryAfterSeconds: 7 });
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toMatchObject({ retryAfterSeconds: 7 });
    });

    it('lỗi mạng và hết hạn có status 0, phản hồi không phải JSON có reason invalid_response', async () => {
      const offline = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: 'http://127.0.0.1:1', groupsSettingsBaseUrl: 'http://127.0.0.1:1' });
      await expect(offline.getGroup(FLOW, GROUP)).rejects.toMatchObject({ name: 'GoogleUnavailableError', status: 0, reason: 'network_error' });

      const timedOut = new DirectoryClient(tokens, {
        directoryAdmin: ADMIN,
        baseUrl: fake.baseUrl,
        groupsSettingsBaseUrl: fake.baseUrl,
        fetch: async () => {
          throw new DOMException('hết hạn', 'TimeoutError');
        },
      });
      await expect(timedOut.getGroup(FLOW, GROUP)).rejects.toMatchObject({ status: 0, reason: 'timeout' });

      const garbled = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl, fetch: async () => new Response('<html>', { status: 200 }) });
      await expect(garbled.getGroup(FLOW, GROUP)).rejects.toMatchObject({ status: 200, reason: 'invalid_response' });
    });

    it('thông điệp lỗi của Google nằm ở `detail` đã cắt gọn, không đưa vào message của lỗi, reason lạ rơi về status của Google', async () => {
      const text = 'sendAsEmail is not a valid user or group';
      fake.failNext('sendAs.get', { status: 400, message: text });
      const error = await sendAs.getSendAs(HUB_REF, ALIAS).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(GoogleBadRequestError);
      expect((error as GoogleBadRequestError).detail).toBe(text);
      expect((error as Error).message).not.toContain(text);

      fake.failNext('sendAs.get', { status: 400, message: `${'x'.repeat(500)}\u0007\n` });
      const long = (await sendAs.getSendAs(HUB_REF, ALIAS).catch((e: unknown) => e)) as GoogleApiError;
      expect(long.detail).toBe('x'.repeat(200));

      fake.failNext('sendAs.get', { status: 400, reason: 'có dấu cách và ký tự lạ!' });
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).rejects.toMatchObject({ reason: 'INVALID_ARGUMENT' });
    });
  });

  describe('máy chủ Google giả: đếm lời gọi, gài lỗi, đồng hồ giả lập', () => {
    it('đếm theo thao tác, gài chuỗi lỗi rồi trả bình thường, reset xóa lời gọi và dữ liệu', async () => {
      fake.addGroup(GROUP);
      fake.failNext('groups.get', { status: 503 }, { status: 429 });
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toMatchObject({ status: 503 });
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toMatchObject({ status: 429 });
      await expect(directory.getGroup(FLOW, GROUP)).resolves.toMatchObject({ email: GROUP });
      expect(fake.callCount('groups.get')).toBe(3);
      expect(fake.callCount('members.list')).toBe(0);
      expect(fake.calls.map((call) => call.status)).toEqual([503, 429, 200]);

      fake.failNext('*', { status: 500 });
      await expect(directory.listMembers(FLOW, GROUP)).rejects.toMatchObject({ status: 500 });

      fake.reset();
      expect(fake.callCount()).toBe(0);
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('thay đổi hiện ra với lời gọi đọc sau propagationMs của đồng hồ giả lập, còn lời gọi ghi kiểm trùng ngay (SPEC-2/R-06)', async () => {
      fake.propagationMs = 90_000;
      await directory.insertGroup(FLOW, { email: GROUP, name: 'Nhom A' });
      await directory.insertMember(FLOW, GROUP, { email: HUB });

      await expect(directory.getGroup(FLOW, GROUP)).rejects.toBeInstanceOf(GoogleNotFoundError);
      await expect(directory.insertGroup(FLOW, { email: GROUP, name: 'Nhom A' })).rejects.toBeInstanceOf(GoogleConflictError);

      clock.advance(89_999);
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toBeInstanceOf(GoogleNotFoundError);
      clock.advance(1);
      await expect(directory.getGroup(FLOW, GROUP)).resolves.toMatchObject({ email: GROUP });
      await expect(directory.listMembers(FLOW, GROUP)).resolves.toEqual([expect.objectContaining({ email: HUB })]);

      // Xóa cũng chỉ hiện ra sau độ trễ: trước đó đọc vẫn thấy.
      await directory.deleteMember(FLOW, GROUP, HUB);
      await expect(directory.listMembers(FLOW, GROUP)).resolves.toHaveLength(1);
      clock.advance(90_000);
      await expect(directory.listMembers(FLOW, GROUP)).resolves.toEqual([]);

      await directory.deleteGroup(FLOW, GROUP);
      await expect(directory.getGroup(FLOW, GROUP)).resolves.toMatchObject({ email: GROUP });
      clock.advance(90_000);
      await expect(directory.getGroup(FLOW, GROUP)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });
  });

  describe('ghi alias, đổi địa chỉ chính và send-as (DSN-1/RZ-30, RZ-39, scope gmail.settings.sharing và admin.directory.user)', () => {
    const NEW_PRIMARY = testAddress('moi');

    it('mỗi hàm ghi mới gọi dưới địa chỉ ngoài danh sách bị ImpersonationDeniedError, 0 lời gọi tới máy chủ giả', async () => {
      const logger = createLogger();
      const gate = new ImpersonationGate({ logger, hubAddresses: () => [HUB], directoryAdmin: ADMIN, probeMailboxes: [], linkedMailboxes: [] });
      const tokenFetch: typeof fetch = async (input) =>
        String(input).endsWith(':signJwt') ? Response.json({ signedJwt: 'jwt' }) : Response.json({ access_token: 'chain-token', expires_in: 3600 });
      const auth = new GoogleAuthService(gate, new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'federated', logger, fetch: tokenFetch }));
      const rogue = makeDirectory(auth, OUTSIDE);
      const send = new GmailSendAsClient(auth, { baseUrl: fake.baseUrl });
      const outsideRef = { flow: FLOW, mailbox: OUTSIDE } as const;

      const results = await Promise.allSettled([
        rogue.insertUserAlias(FLOW, HUB, ALIAS),
        rogue.deleteUserAlias(FLOW, HUB, ALIAS),
        rogue.updateUserPrimaryEmail(FLOW, HUB, NEW_PRIMARY),
        send.createSendAs(outsideRef, { sendAsEmail: ALIAS }),
        send.deleteSendAs(outsideRef, ALIAS),
      ]);
      for (const result of results) {
        expect(result.status).toBe('rejected');
        expect((result as PromiseRejectedResult).reason).toBeInstanceOf(ImpersonationDeniedError);
      }
      expect(fake.callCount()).toBe(0);
    });

    it('insertUserAlias, deleteUserAlias, updateUserPrimaryEmail xin token scope admin.directory.user; createSendAs và deleteSendAs xin scope gmail.settings.sharing, mỗi lời gọi một token mới', async () => {
      expect(GOOGLE_SCOPES.directory_user).toBe('https://www.googleapis.com/auth/admin.directory.user');
      expect(GOOGLE_SCOPES.gmail_settings_sharing).toBe('https://www.googleapis.com/auth/gmail.settings.sharing');
      fake.addUser(HUB);
      fake.addMailbox(HUB, { token: 'rotating-token-4' });

      await directory.insertUserAlias(FLOW, HUB, ALIAS);
      await directory.deleteUserAlias(FLOW, HUB, ALIAS);
      await directory.updateUserPrimaryEmail(FLOW, HUB, NEW_PRIMARY);
      expect(tokens.requests).toEqual(
        Array.from({ length: 3 }, () => ({ flow: FLOW, mailbox: ADMIN, scope: 'https://www.googleapis.com/auth/admin.directory.user' })),
      );

      tokens.requests.length = 0;
      await sendAs.createSendAs(HUB_REF, { sendAsEmail: ALIAS });
      await sendAs.deleteSendAs(HUB_REF, ALIAS);
      expect(tokens.requests).toEqual(
        Array.from({ length: 2 }, () => ({ flow: FLOW, mailbox: HUB, scope: 'https://www.googleapis.com/auth/gmail.settings.sharing' })),
      );
      expect(fake.calls.map((call) => call.authorization)).toEqual([1, 2, 3, 4, 5].map((n) => `Bearer rotating-token-${n}`));
    });

    it('users.aliases.insert thêm alias, hiện ra khi liệt kê; 409 khi địa chỉ đã có chủ, 404 khi user không có', async () => {
      fake.addUser(HUB);
      fake.addUser(OTHER_HUB);

      await expect(directory.insertUserAlias(FLOW, HUB, ALIAS)).resolves.toMatchObject({ alias: ALIAS, primaryEmail: HUB });
      expect(fake.calls[0]).toMatchObject({ method: 'POST', path: `${PREFIX}/users/${encodeURIComponent(HUB)}/aliases`, body: { alias: ALIAS } });
      await expect(directory.listUserAliases(FLOW, HUB)).resolves.toEqual([{ alias: ALIAS, primaryEmail: HUB }]);

      await expect(directory.insertUserAlias(FLOW, OTHER_HUB, ALIAS)).rejects.toBeInstanceOf(GoogleConflictError);
      await expect(directory.insertUserAlias(FLOW, HUB, OTHER_HUB)).rejects.toBeInstanceOf(GoogleConflictError);
      await expect(directory.insertUserAlias(FLOW, OUTSIDE, testAddress('x1'))).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('users.aliases.delete gỡ alias; 404 khi địa chỉ không phải alias của user; khóa mã hóa, khóa rỗng bị từ chối trước khi gọi', async () => {
      fake.addUser(HUB);
      fake.addUserAlias(HUB, ALIAS);

      await expect(directory.deleteUserAlias(FLOW, HUB, ALIAS)).resolves.toBeUndefined();
      expect(fake.calls[0]).toMatchObject({ method: 'DELETE', path: `${PREFIX}/users/${encodeURIComponent(HUB)}/aliases/${encodeURIComponent(ALIAS)}` });
      await expect(directory.listUserAliases(FLOW, HUB)).resolves.toEqual([]);
      await expect(directory.deleteUserAlias(FLOW, HUB, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
      await expect(directory.deleteUserAlias(FLOW, OUTSIDE, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);

      fake.calls.length = 0;
      tokens.requests.length = 0;
      await expect(directory.deleteUserAlias(FLOW, HUB, '')).rejects.toBeInstanceOf(RangeError);
      await expect(directory.insertUserAlias(FLOW, HUB, ' ')).rejects.toBeInstanceOf(RangeError);
      await expect(directory.updateUserPrimaryEmail(FLOW, HUB, '')).rejects.toBeInstanceOf(RangeError);
      expect(fake.callCount()).toBe(0);
      expect(tokens.requests).toEqual([]);
    });

    it('users.delete gỡ user bằng DELETE với scope admin.directory.user; 404 khi user không có, khóa mã hóa, khóa rỗng bị từ chối trước khi gọi', async () => {
      fake.addUser(HUB);
      fake.addUser(OTHER_HUB);

      await expect(directory.deleteUser(FLOW, OTHER_HUB)).resolves.toBeUndefined();
      expect(fake.calls[0]).toMatchObject({ method: 'DELETE', path: `${PREFIX}/users/${encodeURIComponent(OTHER_HUB)}`, status: 204 });
      expect(tokens.requests).toEqual([{ flow: FLOW, mailbox: ADMIN, scope: 'https://www.googleapis.com/auth/admin.directory.user' }]);
      await expect(directory.getUser(FLOW, OTHER_HUB)).rejects.toBeInstanceOf(GoogleNotFoundError);
      await expect(directory.getUser(FLOW, HUB)).resolves.toMatchObject({ primaryEmail: HUB });
      await expect(directory.deleteUser(FLOW, OTHER_HUB)).rejects.toBeInstanceOf(GoogleNotFoundError);

      fake.calls.length = 0;
      await expect(directory.deleteUser(FLOW, ' ')).rejects.toBeInstanceOf(RangeError);
      expect(fake.callCount()).toBe(0);
    });

    it('users.update đổi primaryEmail bằng PUT, địa chỉ cũ thành alias; 409 khi địa chỉ mới đã có chủ, 404 khi user không có', async () => {
      fake.addUser(HUB);
      fake.addUser(OTHER_HUB);

      await expect(directory.updateUserPrimaryEmail(FLOW, HUB, NEW_PRIMARY)).resolves.toMatchObject({ primaryEmail: NEW_PRIMARY });
      expect(fake.calls[0]).toMatchObject({ method: 'PUT', path: `${PREFIX}/users/${encodeURIComponent(HUB)}`, body: { primaryEmail: NEW_PRIMARY } });
      await expect(directory.getUser(FLOW, NEW_PRIMARY)).resolves.toMatchObject({ primaryEmail: NEW_PRIMARY });
      await expect(directory.listUserAliases(FLOW, NEW_PRIMARY)).resolves.toEqual([{ alias: HUB, primaryEmail: NEW_PRIMARY }]);

      await expect(directory.updateUserPrimaryEmail(FLOW, NEW_PRIMARY, OTHER_HUB)).rejects.toBeInstanceOf(GoogleConflictError);
      await expect(directory.updateUserPrimaryEmail(FLOW, OUTSIDE, testAddress('x2'))).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('ghi alias và đổi địa chỉ chính chỉ hiện ra với lời gọi đọc sau propagationMs của đồng hồ giả lập', async () => {
      fake.addUser(HUB);
      fake.propagationMs = 60_000;

      await directory.updateUserPrimaryEmail(FLOW, HUB, NEW_PRIMARY);
      await expect(directory.getUser(FLOW, NEW_PRIMARY)).rejects.toBeInstanceOf(GoogleNotFoundError);
      await expect(directory.getUser(FLOW, HUB)).resolves.toMatchObject({ primaryEmail: HUB });
      clock.advance(60_000);
      await expect(directory.getUser(FLOW, NEW_PRIMARY)).resolves.toMatchObject({ primaryEmail: NEW_PRIMARY });

      await directory.insertUserAlias(FLOW, NEW_PRIMARY, ALIAS);
      await expect(directory.getUser(FLOW, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
      clock.advance(60_000);
      await expect(directory.getUser(FLOW, ALIAS)).resolves.toMatchObject({ primaryEmail: NEW_PRIMARY });

      await directory.deleteUserAlias(FLOW, NEW_PRIMARY, ALIAS);
      await expect(directory.getUser(FLOW, ALIAS)).resolves.toMatchObject({ primaryEmail: NEW_PRIMARY });
      clock.advance(60_000);
      await expect(directory.getUser(FLOW, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('createSendAs tạo send-as qua users/me, đọc lại được; 409 khi đã có; deleteSendAs xóa, 404 khi không còn', async () => {
      fake.addMailbox(HUB, { token: 'rotating-token-1' });

      await expect(sendAs.createSendAs(HUB_REF, { sendAsEmail: ALIAS, displayName: 'Alias A' })).resolves.toMatchObject({ sendAsEmail: ALIAS, displayName: 'Alias A' });
      expect(fake.calls[0]).toMatchObject({ method: 'POST', path: '/gmail/v1/users/me/settings/sendAs', body: { sendAsEmail: ALIAS, displayName: 'Alias A' } });
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).resolves.toMatchObject({ sendAsEmail: ALIAS });
      await expect(sendAs.createSendAs(HUB_REF, { sendAsEmail: ALIAS })).rejects.toBeInstanceOf(GoogleConflictError);

      await expect(sendAs.deleteSendAs(HUB_REF, ALIAS)).resolves.toBeUndefined();
      expect(fake.calls[3]).toMatchObject({ method: 'DELETE', path: `/gmail/v1/users/me/settings/sendAs/${encodeURIComponent(ALIAS)}` });
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
      await expect(sendAs.deleteSendAs(HUB_REF, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);

      fake.calls.length = 0;
      await expect(sendAs.createSendAs(HUB_REF, { sendAsEmail: ' ' })).rejects.toBeInstanceOf(RangeError);
      await expect(sendAs.deleteSendAs(HUB_REF, '')).rejects.toBeInstanceOf(RangeError);
      expect(fake.callCount()).toBe(0);
    });

    it('send-as tạo và xóa chỉ hiện ra với lời gọi đọc sau propagationMs', async () => {
      fake.addMailbox(HUB, { token: 'rotating-token-1' });
      fake.propagationMs = 90_000;

      await sendAs.createSendAs(HUB_REF, { sendAsEmail: ALIAS });
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
      clock.advance(90_000);
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).resolves.toMatchObject({ sendAsEmail: ALIAS });

      await sendAs.deleteSendAs(HUB_REF, ALIAS);
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).resolves.toMatchObject({ sendAsEmail: ALIAS });
      clock.advance(90_000);
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });

    it('lỗi gài vào từng thao tác ghi mới thành lỗi có tên, và không để lại thay đổi', async () => {
      fake.addUser(HUB);
      fake.addMailbox(HUB, { token: 'rotating-token-1' });
      const cases: [Parameters<typeof fake.failNext>[0], () => Promise<unknown>][] = [
        ['users.aliases.insert', () => directory.insertUserAlias(FLOW, HUB, ALIAS)],
        ['users.aliases.delete', () => directory.deleteUserAlias(FLOW, HUB, ALIAS)],
        ['users.update', () => directory.updateUserPrimaryEmail(FLOW, HUB, NEW_PRIMARY)],
        ['sendAs.create', () => sendAs.createSendAs(HUB_REF, { sendAsEmail: ALIAS })],
        ['sendAs.delete', () => sendAs.deleteSendAs(HUB_REF, ALIAS)],
      ];
      for (const [operation, run] of cases) {
        fake.failNext(operation, { status: 503 });
        await expect(run()).rejects.toBeInstanceOf(GoogleUnavailableError);
        expect(fake.callCount(operation)).toBe(1);
      }
      await expect(directory.listUserAliases(FLOW, HUB)).resolves.toEqual([]);
      await expect(sendAs.getSendAs(HUB_REF, ALIAS)).rejects.toBeInstanceOf(GoogleNotFoundError);
    });
  });
});

describe('GoogleModule cung cấp client Directory và send-as (PLAN-3/TK-06)', () => {
  it('resolve được DirectoryClient và GmailSendAsClient, giữ nguyên provider cũ, và cổng mạo danh của module chặn trước mọi lời gọi mạng', async () => {
    const app = await NestFactory.createApplicationContext(
      GoogleModule.register({
        serviceAccount: SERVICE_ACCOUNT,
        federatedToken: async () => 'federated',
        hubAddresses: () => [HUB],
        directoryAdmin: ADMIN,
        probeMailboxes: [],
        linkedMailboxes: [],
      }),
      { logger: false },
    );
    try {
      const client = app.get(DirectoryClient);
      expect(client).toBeInstanceOf(DirectoryClient);
      expect(app.get(DirectoryClient)).toBe(client);
      const send = app.get(GmailSendAsClient);
      expect(send).toBeInstanceOf(GmailSendAsClient);
      await expect(send.getSendAs({ flow: FLOW, mailbox: OUTSIDE }, ALIAS)).rejects.toBeInstanceOf(ImpersonationDeniedError);

      // Provider và export của các task trước còn nguyên.
      expect(app.get(GmailMailClient)).toBeInstanceOf(GmailMailClient);
      expect(app.get(GoogleAuthService)).toBeInstanceOf(GoogleAuthService);
      expect(app.get(ImpersonationGate)).toBeInstanceOf(ImpersonationGate);
    } finally {
      await app.close();
    }
  });
});
