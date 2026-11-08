import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../../src/common/errors/error-codes';
import { DirectoryClient } from '../../src/google/directory.client';
import { GoogleUnavailableError } from '../../src/google/google-errors';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { DIRECTORY_CONFLICT_CODE, DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { testAddress } from '../support/accounts';
import { FakeGoogle } from '../support/fake-google';

// PLAN-3/TK-11, SPEC-2/R-03, DSN-1/RZ-24: kiểm directory Google trước khi ghi, qua máy chủ Google giả (HTTP thật).
const FLOW = GOOGLE_FLOW.hub;
const ADMIN = testAddress('dir-admin');
const HUB = testAddress('hub-1');
const OTHER_HUB = testAddress('hub-2');
const BINH = testAddress('binh.tran');
const DUNG = testAddress('dung.pham');
const GIANG = testAddress('giang');
const OWNER_PRIMARY = testAddress('owner-primary');

const tokens = { getAccessToken: async (): Promise<string> => 'test-token' };

describe('kiểm directory trước khi ghi (PLAN-3/TK-11)', () => {
  const fake = new FakeGoogle();
  let directory: DirectoryClient;
  let checker: DirectoryConflictChecker;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    directory = new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    checker = new DirectoryConflictChecker(directory);
  });

  const rejection = async (run: Promise<void>): Promise<AppError> => {
    const error = await run.then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  };

  const expectConflict = (error: AppError, holder: string, address = GIANG): void => {
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe(DIRECTORY_CONFLICT_CODE);
    expect(error.details).toEqual({ holder, address });
  };

  const onlyReads = (): boolean => fake.calls.every((call) => call.method === 'GET');

  it('SPEC-2/AC-11: địa chỉ là user Workspace có licence thì từ chối 409 nêu đó là user Workspace, Google không bị ghi gì', async () => {
    fake.addUser(BINH, { isMailboxSetup: true });

    const error = await rejection(checker.assertAddressFree(FLOW, { address: BINH }));

    expectConflict(error, 'workspace_user', BINH);
    expect(fake.callCount()).toBeGreaterThan(0);
    expect(onlyReads()).toBe(true);
  });

  it('SPEC-2/AC-11: địa chỉ viết hoa và có khoảng trắng hai đầu vẫn tra ra user Workspace', async () => {
    fake.addUser(BINH);

    const error = await rejection(checker.assertAddressFree(FLOW, { address: `  ${BINH.toUpperCase()} ` }));

    expect(error.details).toEqual({ holder: 'workspace_user', address: BINH });
  });

  it('SPEC-2/R-03: địa chỉ là alias của một user Workspace thì 409 nêu đó là alias, không nêu địa chỉ chính của user', async () => {
    fake.addUser(OWNER_PRIMARY);
    fake.addUserAlias(OWNER_PRIMARY, GIANG);

    const error = await rejection(checker.assertAddressFree(FLOW, { address: GIANG }));

    expectConflict(error, 'workspace_user_alias');
    expect(JSON.stringify(error.details)).not.toContain(OWNER_PRIMARY);
    expect(onlyReads()).toBe(true);
  });

  it('SPEC-2/R-03: địa chỉ là một group thì 409 nêu đó là group', async () => {
    fake.addGroup(GIANG, { members: [HUB] });

    const error = await rejection(checker.assertAddressFree(FLOW, { address: GIANG }));

    expectConflict(error, 'group');
    expect(onlyReads()).toBe(true);
  });

  it('SPEC-6/AC-62: 409 của group nêu cả địa chỉ đang xung đột (DSN-1/RZ-24), đã chuẩn hóa', async () => {
    fake.addGroup(GIANG, { members: [HUB] });

    const error = await rejection(checker.assertAddressFree(FLOW, { address: ` ${GIANG.toUpperCase()} ` }));

    expect(error.details).toEqual({ holder: 'group', address: GIANG });
  });

  it('SPEC-2/AC-91: bản ghi cũ đã xóa không chặn tạo lại, Google không còn ai giữ địa chỉ thì kiểm đạt và chỉ đọc', async () => {
    fake.addUser(OWNER_PRIMARY);
    fake.addUserAlias(OWNER_PRIMARY, DUNG);
    fake.addGroup(DUNG, { members: [HUB] });
    // Alias vừa bị xóa: Google đã gỡ alias khỏi user và xóa group của nó.
    await directory.deleteUserAlias(FLOW, OWNER_PRIMARY, DUNG);
    await directory.deleteGroup(FLOW, DUNG);
    fake.calls.length = 0;

    await expect(checker.assertAddressFree(FLOW, { address: DUNG })).resolves.toBeUndefined();

    expect(fake.callCount('users.get')).toBe(1);
    expect(fake.callCount('groups.get')).toBe(1);
    expect(onlyReads()).toBe(true);
  });

  it('SPEC-2/AC-91: địa chỉ chưa từng có trong directory thì kiểm đạt', async () => {
    await expect(checker.assertAddressFree(FLOW, { address: DUNG })).resolves.toBeUndefined();
  });

  it('SPEC-2/R-03: gửi lại alias setup incomplete mà group của chính alias có hub dự định là thành viên thì không coi là xung đột', async () => {
    fake.addGroup(GIANG, { members: [HUB] });

    await expect(checker.assertAddressFree(FLOW, { address: GIANG, resend: { hubAddress: HUB } })).resolves.toBeUndefined();

    expect(fake.callCount('members.list')).toBe(1);
    expect(onlyReads()).toBe(true);
  });

  it('SPEC-2/R-03: gửi lại nhưng hub dự định không phải thành viên của group thì 409 nêu group', async () => {
    fake.addGroup(GIANG, { members: [OTHER_HUB] });

    const error = await rejection(checker.assertAddressFree(FLOW, { address: GIANG, resend: { hubAddress: HUB } }));

    expectConflict(error, 'group');
  });

  it('SPEC-2/R-03: gửi lại nhưng người giữ địa chỉ là user Workspace thì vẫn 409 nêu user', async () => {
    fake.addUser(GIANG);
    fake.addGroup(GIANG, { members: [HUB] });

    const error = await rejection(checker.assertAddressFree(FLOW, { address: GIANG, resend: { hubAddress: HUB } }));

    expectConflict(error, 'workspace_user');
  });

  it('SPEC-2/R-03: group có hub là thành viên nhưng không phải gửi lại (tạo mới) vẫn là xung đột', async () => {
    fake.addGroup(GIANG, { members: [HUB] });

    const error = await rejection(checker.assertAddressFree(FLOW, { address: GIANG }));

    expectConflict(error, 'group');
    expect(fake.callCount('members.list')).toBe(0);
  });

  it('SPEC-2/R-03: Google chưa trả lời được thì lỗi đi tiếp nguyên vẹn, không coi địa chỉ là trống', async () => {
    fake.failNext('users.get', { status: 503 });

    await expect(checker.assertAddressFree(FLOW, { address: GIANG })).rejects.toBeInstanceOf(GoogleUnavailableError);
    expect(fake.callCount('groups.get')).toBe(0);
  });
});
