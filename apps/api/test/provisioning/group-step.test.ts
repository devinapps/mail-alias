import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import type { ReadBackClock } from '../../src/google/read-back';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { GroupStep, type ProvisioningStepContext, type StepResult } from '../../src/provisioning/steps/group.step';
import { testAddress } from '../support/accounts';
import { FakeClock, FakeGoogle } from '../support/fake-google';

// PLAN-3/TK-12, SPEC-2/R-05, DSN-1/RZ-26: bước tạo group trên hub, đọc lại cài đặt và danh sách thành viên mới tính xong theo SPEC-2/R-06.
// chạy qua máy chủ Google giả (HTTP thật) với độ trễ lan truyền (propagationMs) theo đồng hồ giả lập, mọi chờ đợi đi qua đồng hồ tiêm vào.
const FLOW = GOOGLE_FLOW.hub;
const ADMIN = testAddress('dir-admin');
const HUB_1 = testAddress('hub1');
const OTHER = testAddress('khac');
const GIANG = testAddress('giang');
const OWNER_PRIMARY = testAddress('owner-primary');
const TEN_MINUTES_MS = 600_000;

// Năm giá trị của SPEC-2/R-05 theo tên trường của Groups Settings API (DSN-1/RZ-26).
const R05_SETTINGS = {
  whoCanPostMessage: 'ANYONE_CAN_POST',
  whoCanJoin: 'INVITED_CAN_JOIN',
  allowExternalMembers: 'false',
  messageModerationLevel: 'MODERATE_NONE',
  isArchived: 'true',
};

describe('bước tạo group (PLAN-3/TK-12)', () => {
  const clock = new FakeClock();
  const fake = new FakeGoogle({ clock });
  const tokens = { getAccessToken: async (): Promise<string> => 'group-step-token' };
  const sleeps: number[] = [];
  const timer: ReadBackClock = {
    now: clock.now,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock.advance(ms);
    },
  };
  let directory: DirectoryClient;
  let step: GroupStep;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.propagationMs = 0;
    sleeps.length = 0;
    directory = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    step = new GroupStep(directory, new DirectoryConflictChecker(directory));
  });

  const context = (overrides: Partial<ProvisioningStepContext> = {}): ProvisioningStepContext => ({
    flow: FLOW,
    address: GIANG,
    hubAddress: HUB_1,
    clock: timer,
    ...overrides,
  });

  const failureOf = (result: StepResult) => {
    expect(result.status).toBe('failed');
    if (result.status !== 'failed') throw new Error('unreachable');
    return result.failure;
  };

  it('SPEC-2/AC-14: alias giang vừa cấp phát trên hub-1, đọc thành viên của group từ Google thì chỉ có hub-1', async () => {
    fake.propagationMs = 5_000;

    const result = await step.run(context());

    expect(result).toMatchObject({ step: 'group', status: 'done' });
    // Đọc từ Google (không phải trạng thái ghi của máy chủ giả): chỉ một thành viên là hub.
    const members = await directory.listMembers(FLOW, GIANG);
    expect(members.map((member) => member.email)).toEqual([HUB_1]);
    expect(fake.membersOf(GIANG)).toEqual([HUB_1]);
    // Bước chờ đọc lại qua đồng hồ tiêm vào tới khi độ trễ lan truyền qua.
    expect(clock.now()).toBeGreaterThanOrEqual(result.firstCallAt + 5_000);
    expect(fake.callCount('groups.insert')).toBe(1);
    expect(fake.callCount('members.insert')).toBe(1);
  });

  it('SPEC-2/AC-73: group giang vừa tạo, đọc cài đặt từ Google thì nhận mail từ mọi người, chỉ tham gia qua lời mời, không cho thành viên ngoài, không kiểm duyệt, có lưu trữ thư', async () => {
    fake.propagationMs = 5_000;

    const result = await step.run(context());
    expect(result.status).toBe('done');

    const settings = await directory.getGroupSettings(FLOW, GIANG);
    expect(settings).toMatchObject(R05_SETTINGS);
    // "Có lưu trữ" là isArchived; archiveOnly (đóng group với thư mới) không được đặt.
    const update = fake.calls.find((call) => call.operation === 'groupssettings.update');
    expect(update?.body).toEqual(R05_SETTINGS);
  });

  it('SPEC-2/R-06: group đã hiện sẵn nhưng cài đặt chỉ hiện ra sau độ trễ lan truyền thì bước chưa xong cho tới khi đọc lại thấy đủ năm giá trị', async () => {
    fake.addGroup(GIANG, { members: [HUB_1] });
    fake.propagationMs = 30_000;
    const firstCallAt = clock.now();

    const result = await step.run(context({ firstCallAt }));

    expect(result.status).toBe('done');
    expect(sleeps.length).toBeGreaterThan(0);
    expect(clock.now() - firstCallAt).toBeGreaterThanOrEqual(30_000);
    expect(await directory.getGroupSettings(FLOW, GIANG)).toMatchObject(R05_SETTINGS);
  });

  it('SPEC-2/R-06: đọc lại thấy đủ ở đúng 10 phút 0 giây tính từ lần gọi đầu thì bước vẫn xong', async () => {
    fake.propagationMs = TEN_MINUTES_MS;
    const firstCallAt = clock.now();

    const result = await step.run(context({ firstCallAt }));

    expect(result).toMatchObject({ step: 'group', status: 'done' });
    expect(clock.now() - firstCallAt).toBe(TEN_MINUTES_MS);
  });

  it('SPEC-2/R-06: đọc lại không thấy đủ cho tới 10 phút 1 giây thì bước lỗi và nêu tên bước group', async () => {
    fake.propagationMs = TEN_MINUTES_MS + 1_000;

    const result = await step.run(context());

    const failure = failureOf(result);
    expect(result.step).toBe('group');
    expect(failure.kind).toBe('timeout');
    expect(failure.message).toContain('group');
  });

  it('SPEC-2/R-06: mốc firstCallAt được giữ qua lần chạy lại, hạn 10 phút tính từ lần gọi đầu chứ không từ lần chạy lại', async () => {
    fake.propagationMs = 5_000;
    const firstCallAt = clock.now() - (TEN_MINUTES_MS - 1_000);

    const result = await step.run(context({ firstCallAt }));

    // Chỉ còn 1 giây tới hạn mà Google cần 5 giây: lỗi hết hạn, và kết quả mang đúng mốc đã truyền.
    expect(failureOf(result).kind).toBe('timeout');
    expect(result.firstCallAt).toBe(firstCallAt);
  });

  it('SPEC-2/R-05: group đã tạo sẵn với hub là thành viên (409 khi insert) thì chạy lại vẫn xong, không tạo trùng, cài đặt được đặt lại đúng', async () => {
    fake.addGroup(GIANG, { members: [HUB_1] });

    const result = await step.run(context());

    expect(result.status).toBe('done');
    expect(fake.calls.find((call) => call.operation === 'groups.insert')?.status).toBe(409);
    expect(fake.membersOf(GIANG)).toEqual([HUB_1]);
    expect(await directory.getGroupSettings(FLOW, GIANG)).toMatchObject(R05_SETTINGS);
  });

  it('SPEC-2/R-05: chạy lại sau khi bước đã xong thì vẫn xong và danh sách thành viên vẫn chỉ có hub', async () => {
    expect((await step.run(context())).status).toBe('done');
    const second = await step.run(context());

    expect(second.status).toBe('done');
    expect(fake.membersOf(GIANG)).toEqual([HUB_1]);
    expect(await directory.getGroupSettings(FLOW, GIANG)).toMatchObject(R05_SETTINGS);
  });

  it('SPEC-2/R-06: group không liên quan đang giữ địa chỉ (hub không là thành viên) thì bước lỗi ngay nêu group, không đổi cài đặt hay thành viên của group đó', async () => {
    fake.addGroup(GIANG, { members: [OTHER] });

    const result = await step.run(context());

    const failure = failureOf(result);
    expect(result.step).toBe('group');
    expect(failure.kind).toBe('conflict');
    expect(failure.holder).toBe('group');
    expect(fake.callCount('groupssettings.update')).toBe(0);
    expect(fake.callCount('members.insert')).toBe(0);
    expect(fake.membersOf(GIANG)).toEqual([OTHER]);
    expect(sleeps).toEqual([]);
  });

  it('SPEC-2/R-06: user Workspace đang giữ địa chỉ thì bước lỗi ngay nêu user, không ghi gì thêm', async () => {
    fake.addUser(OWNER_PRIMARY);
    fake.addUserAlias(OWNER_PRIMARY, GIANG);
    // Google thật trả 409 khi insert group trùng địa chỉ alias của user; máy chủ giả không kiểm chéo nên gài lỗi.
    fake.failNext('groups.insert', { status: 409 });

    const result = await step.run(context());

    const failure = failureOf(result);
    expect(failure.kind).toBe('conflict');
    expect(failure.holder).toBe('workspace_user_alias');
    expect(JSON.stringify(failure)).not.toContain(OWNER_PRIMARY);
    expect(fake.callCount('groupssettings.update')).toBe(0);
    expect(fake.callCount('members.insert')).toBe(0);
  });

  it('SPEC-2/R-05: group có thêm một thành viên ngoài hub thì danh sách không bao giờ là [hub], bước lỗi hết hạn nêu tên bước', async () => {
    fake.addGroup(GIANG, { members: [HUB_1, OTHER] });

    const result = await step.run(context());

    expect(failureOf(result).kind).toBe('timeout');
    expect(result.step).toBe('group');
    expect(fake.membersOf(GIANG).sort()).toEqual([HUB_1, OTHER].sort());
  });

  it('SPEC-2/R-05: lỗi Google khác 409 (thiếu quyền khi đặt cài đặt) thì bước lỗi ngay nêu tên bước và mã Google, không thêm thành viên', async () => {
    fake.failNext('groupssettings.update', { status: 403 });

    const result = await step.run(context());

    const failure = failureOf(result);
    expect(result.step).toBe('group');
    expect(failure).toMatchObject({ kind: 'google_error', googleStatus: 403 });
    expect(fake.callCount('members.insert')).toBe(0);
    expect(sleeps).toEqual([]);
  });

  it('SPEC-2/R-05: địa chỉ hub viết hoa vẫn khớp thành viên đã đọc lại', async () => {
    const result = await step.run(context({ hubAddress: HUB_1.toUpperCase() }));

    expect(result.status).toBe('done');
  });
});
