import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import type { GoogleAccessRequest } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import type { ReadBackClock } from '../../src/google/read-back';
import { ResourceLister, type CleanupListing } from '../../src/provisioning/cleanup/resource-lister';
import { ResourceRemover } from '../../src/provisioning/cleanup/resource-remover';
import { testAddress } from '../support/accounts';
import { FakeClock, FakeGoogle } from '../support/fake-google';

// PLAN-3/TK-18, SPEC-2/R-09, DSN-1/RZ-30: gỡ tài nguyên Google của một địa chỉ khi xóa alias. Lister và remover chỉ nói chuyện với Google
// (máy chủ Google giả qua HTTP thật, độ trễ lan truyền theo đồng hồ giả lập), không có cơ sở dữ liệu nào trong test: những gì có trên
// Google mà không có trong bản ghi nào vẫn bị gỡ.
const FLOW = GOOGLE_FLOW.hub;
const ADMIN = testAddress('dir-admin');
const HUB_1 = testAddress('hub-1');
const HUB_2 = testAddress('hub-2');
const ALIAS = testAddress('dung.pham');
const TOKEN_SECRET = 'secret-token-do-not-leak';
const PROPAGATION_MS = 30_000;
const TEN_MINUTES_MS = 600_000;

describe('gỡ tài nguyên Google khi xóa alias (PLAN-3/TK-18)', () => {
  const clock = new FakeClock();
  const fake = new FakeGoogle({ clock, propagationMs: PROPAGATION_MS });
  const tokens = { getAccessToken: async (request: GoogleAccessRequest): Promise<string> => `${TOKEN_SECRET}-${request.mailbox}` };
  const timer: ReadBackClock = {
    now: clock.now,
    sleep: async (ms) => {
      clock.advance(ms);
    },
  };
  let directory: DirectoryClient;
  let lister: ResourceLister;
  let remover: ResourceRemover;
  // Google thật xóa user bằng users.delete; client và máy chủ giả của TK-06 chưa có thao tác này, nên test dùng cổng này gỡ user trong
  // trạng thái của máy chủ giả (xem báo cáo TK-18).
  const deletedUsers: string[] = [];

  const hubMailbox = (address: string, sendAs: string[] = []): void =>
    fake.addMailbox(address, { token: `${TOKEN_SECRET}-${address}`, sendAs: sendAs.map((sendAsEmail) => ({ sendAsEmail })) });

  const listAll = (): Promise<CleanupListing> => lister.list({ flow: FLOW, address: ALIAS, hubs: [HUB_1, HUB_2], aliasHub: HUB_1 });

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.propagationMs = PROPAGATION_MS;
    deletedUsers.length = 0;
    directory = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    const gmailRead = new GmailMailClient(tokens, { baseUrl: fake.baseUrl });
    const gmailWrite = new GmailSendAsClient(tokens, { baseUrl: fake.baseUrl });
    lister = new ResourceLister(directory, gmailRead);
    remover = new ResourceRemover(directory, gmailWrite, {
      deleteUser: async (_flow, userKey) => {
        deletedUsers.push(userKey);
        const users = fake['users'];
        const found = [...users].find(([, user]) => user.primaries.some((entry) => entry.email === userKey));
        if (found) users.delete(found[0]);
      },
    }, timer);
    fake.addUser(HUB_1);
    fake.addUser(HUB_2);
    hubMailbox(HUB_1);
    hubMailbox(HUB_2);
  });

  const seedGroupAliasResources = (): void => {
    fake.addGroup(ALIAS, { members: [HUB_1] });
    hubMailbox(HUB_1, [ALIAS]);
    fake.addUser(ALIAS);
  };

  const sendAsOf = async (hub: string): Promise<string[]> => (await new GmailMailClient(tokens, { baseUrl: fake.baseUrl }).listSendAs({ flow: FLOW, mailbox: hub })).map((entry) => entry.sendAsEmail);

  it('SPEC-2/AC-26: alias dạng group đã được cấp vai trò admin và có tài khoản Google liên kết, xóa thì group, send-as và tài khoản liên kết bị gỡ, Google xác nhận chúng không còn', async () => {
    seedGroupAliasResources();

    const listing = await listAll();
    expect(listing.resources.map((item) => [item.resource, item.detail])).toEqual([
      ['group', ALIAS],
      ['send_as', `${HUB_1}/${ALIAS}`],
      ['linked_google_account', ALIAS],
    ]);
    expect(listing.unverified).toEqual([]);

    const leftovers = await remover.removeAll(FLOW, listing);

    expect(leftovers).toEqual([]);
    expect(fake.hasGroup(ALIAS)).toBe(false);
    expect(deletedUsers).toEqual([ALIAS]);
    // Chờ lan truyền: bước gỡ chỉ xong khi đọc lại thấy mất, nên đồng hồ đã đi qua độ trễ của Google.
    expect(clock.now()).toBeGreaterThanOrEqual(Date.UTC(2026, 0, 1) + PROPAGATION_MS);
    // Hỏi lại Google (không qua remover): không còn gì cho địa chỉ.
    expect(await sendAsOf(HUB_1)).not.toContain(ALIAS);
    const again = await listAll();
    expect(again.resources).toEqual([]);
    expect(again.unverified).toEqual([]);
  });

  it('SPEC-2/AC-26: plain alias có trên mọi hub (hai hub sau một lần chuyển hub lỗi) đều bị gỡ, mỗi cái ghi đúng hub chứa nó', async () => {
    fake.addUserAlias(HUB_1, ALIAS);
    fake.addUserAlias(HUB_2, ALIAS);
    hubMailbox(HUB_1, [ALIAS]);

    const listing = await listAll();

    // Alias của hub không phải tài khoản Google liên kết dù users.get nhận địa chỉ làm khóa.
    expect(listing.resources.map((item) => [item.resource, item.detail])).toEqual([
      ['plain_alias', `${HUB_1}/${ALIAS}`],
      ['plain_alias', `${HUB_2}/${ALIAS}`],
      ['send_as', `${HUB_1}/${ALIAS}`],
    ]);

    expect(await remover.removeAll(FLOW, listing)).toEqual([]);
    expect((await directory.listUserAliases(FLOW, HUB_1)).map((entry) => entry.alias)).toEqual([]);
    expect((await directory.listUserAliases(FLOW, HUB_2)).map((entry) => entry.alias)).toEqual([]);
    expect(deletedUsers).toEqual([]);
  });

  it('SPEC-2/AC-26: quyết định gỡ gì chỉ dựa vào Google, không dựa vào vai trò hay bản ghi cấu hình (không có DB, group và plain alias dở dang vẫn bị gỡ, không hỏi send-as khi alias không có hub)', async () => {
    fake.addGroup(ALIAS, { members: [HUB_2] });
    fake.addUserAlias(HUB_2, ALIAS);

    const listing = await lister.list({ flow: FLOW, address: ` ${ALIAS.toUpperCase()} `, hubs: [HUB_1, HUB_2] });

    expect(listing.resources.map((item) => [item.resource, item.detail])).toEqual([
      ['group', ALIAS],
      ['plain_alias', `${HUB_2}/${ALIAS}`],
    ]);
    expect(fake.callCount('sendAs.list')).toBe(0);
    expect(await remover.removeAll(FLOW, listing)).toEqual([]);
    expect(fake.hasGroup(ALIAS)).toBe(false);
  });

  it('SPEC-2/AC-26: một bước gỡ lỗi không chặn các bước khác, trả phần còn sót kèm tên và lỗi, không lộ token', async () => {
    seedGroupAliasResources();
    fake.failNext('sendAs.delete', { status: 500 });

    const leftovers = await remover.removeAll(FLOW, await listAll());

    expect(leftovers.map((item) => [item.resource, item.detail])).toEqual([['send_as', `${HUB_1}/${ALIAS}`]]);
    expect(leftovers[0]!.lastError).toContain('500');
    expect(JSON.stringify(leftovers)).not.toContain(TOKEN_SECRET);
    expect(fake.hasGroup(ALIAS)).toBe(false);
    expect(deletedUsers).toEqual([ALIAS]);
  });

  it('SPEC-2/AC-26: lần chạy lại chỉ gỡ phần còn sót, không gọi lại lệnh gỡ group hay tài khoản đã mất', async () => {
    seedGroupAliasResources();
    fake.failNext('sendAs.delete', { status: 500 });
    await remover.removeAll(FLOW, await listAll());
    fake.calls.length = 0;
    deletedUsers.length = 0;

    const second = await listAll();
    expect(second.resources.map((item) => [item.resource, item.detail])).toEqual([['send_as', `${HUB_1}/${ALIAS}`]]);
    expect(await remover.removeAll(FLOW, second)).toEqual([]);

    expect(fake.callCount('sendAs.delete')).toBe(1);
    expect(fake.callCount('groups.delete')).toBe(0);
    expect(fake.callCount('users.aliases.delete')).toBe(0);
    expect(deletedUsers).toEqual([]);
    expect(await sendAsOf(HUB_1)).not.toContain(ALIAS);
  });

  it('SPEC-2/AC-26: hỏi Google lỗi cho một loại tài nguyên thì không coi là không có, báo vào phần chưa xác nhận và vẫn gỡ các loại khác', async () => {
    seedGroupAliasResources();
    fake.failNext('groups.get', { status: 500 });

    const listing = await listAll();

    expect(listing.unverified.map((item) => [item.resource, item.detail])).toEqual([['group', ALIAS]]);
    expect(listing.unverified[0]!.lastError).toContain('500');
    expect(listing.resources.map((item) => item.resource)).toEqual(['send_as', 'linked_google_account']);

    const leftovers = await remover.removeAll(FLOW, listing);

    expect(leftovers.map((item) => [item.resource, item.detail])).toEqual([['group', ALIAS]]);
    expect(fake.hasGroup(ALIAS)).toBe(true);
    expect(deletedUsers).toEqual([ALIAS]);
  });

  it('SPEC-2/AC-26: lệnh gỡ đã nhận nhưng Google vẫn thấy tài nguyên quá 10 phút thì bước đó là phần còn sót', async () => {
    fake.addGroup(ALIAS, { members: [HUB_1] });
    fake.propagationMs = TEN_MINUTES_MS + 60_000;

    const leftovers = await remover.removeAll(FLOW, await listAll());

    expect(fake.callCount('groups.delete')).toBe(1);
    expect(leftovers.map((item) => [item.resource, item.detail])).toEqual([['group', ALIAS]]);
    expect(leftovers[0]!.lastError).toContain('group');
  });

  it('SPEC-2/AC-26: tài nguyên đã mất giữa lúc liệt kê và lúc gỡ (Google trả 404) tính là đã gỡ', async () => {
    fake.addGroup(ALIAS, { members: [HUB_1] });
    const listing = await listAll();
    fake['groups'].clear();

    expect(await remover.removeAll(FLOW, listing)).toEqual([]);
  });
});
