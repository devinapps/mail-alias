import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { GoogleBadRequestError, GoogleForbiddenError, GoogleNotFoundError } from '../../src/google/google-errors';
import type { GoogleAuthService } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { ConflictHolderError, ReadBackTimeoutError, confirmWithReadBack, type ReadBackClock, type ReadBackStep } from '../../src/google/read-back';
import { createSendAsWithRetry } from '../../src/google/send-as';
import { testAddress } from '../support/accounts';
import { FakeClock, FakeGoogle } from '../support/fake-google';

// PLAN-3/TK-07, DSN-1/RZ-27, SPEC-2/R-06: đọc lại từ Google với giới hạn 10 phút, xung đột 409 và thử lại send-as; chạy qua HTTP thật
// tới máy chủ Google giả với độ trễ lan truyền (propagationMs) theo đồng hồ giả lập: mọi chờ đợi đi qua đồng hồ tiêm vào nên test chạy ngay.
const ADMIN = testAddress('dir-admin');
const HUB_1 = testAddress('hub-1');
const HUB_2 = testAddress('hub-2');
const ALIAS = testAddress('hoa');
const GROUP = testAddress('grp-a');
const FLOW = GOOGLE_FLOW.hub;
const HUB_LABELS: Record<string, string> = { [HUB_1]: 'hub-1', [HUB_2]: 'hub-2' };
const TEN_MINUTES_MS = 600_000;
const NOT_VALID_SENTENCE = 'sendAsEmail is not a valid user or group';

describe('đọc lại từ Google, xung đột và thử lại send-as (PLAN-3/TK-07)', () => {
  const clock = new FakeClock();
  const fake = new FakeGoogle({ clock });
  const tokens: Pick<GoogleAuthService, 'getAccessToken'> = { getAccessToken: async () => 'read-back-token' };
  const sleeps: number[] = [];
  const timer: ReadBackClock = {
    now: clock.now,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock.advance(ms);
    },
  };
  let directory: DirectoryClient;
  let sendAs: GmailSendAsClient;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.propagationMs = 0;
    sleeps.length = 0;
    directory = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    sendAs = new GmailSendAsClient(tokens, { baseUrl: fake.baseUrl });
  });

  // Cổng tra bên giữ địa chỉ: hỏi Google (alias của từng hub, rồi group); trả nhãn của bên giữ.
  const lookupHolder = async (address: string): Promise<string | undefined> => {
    for (const hub of [HUB_1, HUB_2]) {
      const aliases = await directory.listUserAliases(FLOW, hub);
      if (aliases.some((entry) => entry.alias === address)) return HUB_LABELS[hub];
    }
    return directory.getGroup(FLOW, address).then(
      () => 'group không liên quan',
      (error: unknown) => {
        if (error instanceof GoogleNotFoundError) return undefined;
        throw error;
      },
    );
  };

  // Bước tạo group: ghi bằng groups.insert, đọc lại bằng groups.get (404 là chưa thấy).
  const groupStep = (): ReadBackStep => ({
    name: 'group',
    write: () => directory.insertGroup(FLOW, { email: GROUP, name: 'Nhom' }),
    read: () => directory.getGroup(FLOW, GROUP).then(() => true),
  });

  // Bước thêm địa chỉ vào hub-1 làm alias: xung đột thì tra bên giữ, chỉ nhận khi là hub-1.
  const addAliasStep = (): ReadBackStep => ({
    name: 'thêm địa chỉ',
    write: () => directory.insertUserAlias(FLOW, HUB_1, ALIAS),
    read: async () => (await directory.listUserAliases(FLOW, HUB_1)).some((entry) => entry.alias === ALIAS),
    conflict: { intendedHolder: 'hub-1', lookupHolder: () => lookupHolder(ALIAS) },
  });

  describe('xung đột 409 tra bên giữ (SPEC-2/R-06)', () => {
    it('SPEC-2/AC-16: Google trả xung đột khi thêm địa chỉ và hub-1 (hub dự định) đang giữ địa chỉ thì bước được tính là xong', async () => {
      fake.addUser(HUB_1);
      fake.addUser(HUB_2);
      fake.addUserAlias(HUB_1, ALIAS);
      fake.propagationMs = 1_000;

      await expect(confirmWithReadBack(addAliasStep(), clock.now(), { clock: timer })).resolves.toBeUndefined();

      expect(fake.callCount('users.aliases.insert')).toBe(1);
      expect(fake.calls.find((call) => call.operation === 'users.aliases.insert')!.status).toBe(409);
    });

    it('SPEC-2/AC-17: Google trả xung đột, hub-2 đang giữ địa chỉ, không có lệnh chuyển hub nào thì bước thất bại ngay và thông báo nêu hub-2 là bên đang giữ', async () => {
      fake.addUser(HUB_1);
      fake.addUser(HUB_2);
      fake.addUserAlias(HUB_2, ALIAS);

      const failure = await confirmWithReadBack(addAliasStep(), clock.now(), { clock: timer }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ConflictHolderError);
      expect((failure as ConflictHolderError).holder).toBe('hub-2');
      expect((failure as Error).message).toContain('hub-2');
      expect(sleeps).toEqual([]);
    });

    it('SPEC-2/AC-139: tạo alias mới trên hub-1, Google trả xung đột, tra bên giữ thấy hub-2 thì bước thất bại ngay ở lần đầu, không thử lại, thông báo nêu hub-2', async () => {
      fake.addUser(HUB_1);
      fake.addUser(HUB_2);
      fake.addUserAlias(HUB_2, ALIAS);

      await expect(confirmWithReadBack(addAliasStep(), clock.now(), { clock: timer })).rejects.toThrow(/hub-2/);

      expect(fake.callCount('users.aliases.insert')).toBe(1);
      expect(sleeps).toEqual([]);
    });

    it('xung đột mà không tra ra bên giữ không bao giờ là thành công', async () => {
      fake.addUser(HUB_1);
      fake.addUserAlias(HUB_1, ALIAS);
      const step: ReadBackStep = { ...addAliasStep(), conflict: { intendedHolder: 'hub-1', lookupHolder: async () => undefined } };

      const failure = await confirmWithReadBack(step, clock.now(), { clock: timer }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ConflictHolderError);
      expect((failure as ConflictHolderError).holder).toBeUndefined();
    });
  });

  describe('đọc lại với giới hạn 10 phút từ lần gọi đầu (SPEC-2/R-06)', () => {
    it('SPEC-2/AC-63: bước tạo group trên hub-1, đọc lại lần đầu thấy group ở phút thứ 9 giây 59 thì bước được tính là xong', async () => {
      fake.propagationMs = 599_000;
      const firstCallAt = clock.now();

      await expect(confirmWithReadBack(groupStep(), firstCallAt, { clock: timer })).resolves.toBeUndefined();

      // Lần đọc thấy group không muộn hơn hạn (lịch đọc có thể chỉ chạm group ở lần đọc cuối đúng hạn).
      expect(clock.now() - firstCallAt).toBeGreaterThanOrEqual(599_000);
      expect(clock.now() - firstCallAt).toBeLessThanOrEqual(TEN_MINUTES_MS);
    });

    it('SPEC-2/AC-129: bước tạo group trên hub-1, đọc lại lần đầu thấy group ở đúng 10 phút 0 giây thì bước được tính là xong', async () => {
      fake.propagationMs = TEN_MINUTES_MS;
      const firstCallAt = clock.now();

      await expect(confirmWithReadBack(groupStep(), firstCallAt, { clock: timer })).resolves.toBeUndefined();

      expect(clock.now() - firstCallAt).toBe(TEN_MINUTES_MS);
    });

    it('SPEC-2/AC-64: bước tạo group trên hub-1, đọc lại không thấy group cho tới 10 phút 1 giây thì bước báo lỗi có nêu tên bước', async () => {
      fake.propagationMs = 601_000;
      const firstCallAt = clock.now();

      const failure = await confirmWithReadBack(groupStep(), firstCallAt, { clock: timer }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ReadBackTimeoutError);
      expect((failure as ReadBackTimeoutError).step).toBe('group');
      expect((failure as Error).message).toContain('group');
      // Lần đọc cuối đúng vào hạn, không đọc quá hạn.
      expect(clock.now() - firstCallAt).toBe(TEN_MINUTES_MS);
    });

    it('SPEC-2/AC-18: Google báo thành công nhưng đọc lại không thấy group trong suốt 10 phút thì bước báo lỗi', async () => {
      fake.propagationMs = 60 * TEN_MINUTES_MS;
      const firstCallAt = clock.now();

      await expect(confirmWithReadBack(groupStep(), firstCallAt, { clock: timer })).rejects.toBeInstanceOf(ReadBackTimeoutError);

      expect(fake.callCount('groups.insert')).toBe(1);
      expect(fake.callCount('groups.get')).toBeGreaterThan(1);
    });

    it('thời gian đo từ first_call_at của lần gọi đầu, không từ lúc hàm được gọi lại', async () => {
      fake.propagationMs = 601_000;
      const firstCallAt = clock.now() - 590_000;

      await expect(confirmWithReadBack({ ...groupStep(), write: undefined }, firstCallAt, { clock: timer })).rejects.toBeInstanceOf(ReadBackTimeoutError);

      expect(fake.callCount('groups.insert')).toBe(0);
    });

    it('lỗi khác 404 khi đọc lại báo ngay, không đọc tiếp', async () => {
      fake.failNext('groups.get', { status: 403 });

      await expect(confirmWithReadBack(groupStep(), clock.now(), { clock: timer })).rejects.toBeInstanceOf(GoogleForbiddenError);

      expect(fake.callCount('groups.get')).toBe(1);
    });
  });

  describe('send-as chỉ thử lại câu "sendAsEmail is not a valid user or group" (SPEC-2/R-06)', () => {
    const request = { sendAsEmail: GROUP, displayName: 'Nhom' };

    beforeEach(() => fake.addMailbox(HUB_1));

    it('SPEC-2/AC-75: đăng ký send-as trả lỗi "sendAsEmail is not a valid user or group" ở hai lần đầu rồi thành công thì thử lại theo back-off và xong ở lần thứ 3', async () => {
      fake.failNext('sendAs.create', { status: 400, message: NOT_VALID_SENTENCE }, { status: 400, message: NOT_VALID_SENTENCE });

      const created = await createSendAsWithRetry(sendAs, { flow: FLOW, mailbox: HUB_1 }, request, { clock: timer });

      expect(created.sendAsEmail).toBe(GROUP);
      expect(fake.callCount('sendAs.create')).toBe(3);
      // Lần 1 không chờ (back-off 0), lần 2 sau 1,5 giây, lần 3 sau 3 giây.
      expect(sleeps).toEqual([1_500, 3_000]);
    });

    it('SPEC-2/AC-76: đăng ký send-as trả lỗi thiếu quyền thì bước báo lỗi ngay ở lần đầu, không thử lại', async () => {
      fake.failNext('sendAs.create', { status: 403 });

      await expect(createSendAsWithRetry(sendAs, { flow: FLOW, mailbox: HUB_1 }, request, { clock: timer })).rejects.toBeInstanceOf(GoogleForbiddenError);

      expect(fake.callCount('sendAs.create')).toBe(1);
      expect(sleeps).toEqual([]);
    });

    it('lỗi 400 khác câu đó báo ngay, không thử lại', async () => {
      fake.failNext('sendAs.create', { status: 400, message: 'Invalid Input' });

      await expect(createSendAsWithRetry(sendAs, { flow: FLOW, mailbox: HUB_1 }, request, { clock: timer })).rejects.toBeInstanceOf(GoogleBadRequestError);

      expect(fake.callCount('sendAs.create')).toBe(1);
    });

    it('hết back-off 0, 1,5, 3, 5 giây mà vẫn lỗi câu đó thì báo lỗi sau lần thử thứ 4', async () => {
      const steps = Array.from({ length: 6 }, () => ({ status: 400, message: NOT_VALID_SENTENCE }));
      fake.failNext('sendAs.create', ...steps);

      await expect(createSendAsWithRetry(sendAs, { flow: FLOW, mailbox: HUB_1 }, request, { clock: timer })).rejects.toBeInstanceOf(GoogleBadRequestError);

      expect(fake.callCount('sendAs.create')).toBe(4);
      expect(sleeps).toEqual([1_500, 3_000, 5_000]);
    });
  });
});
