import { describe, expect, it } from 'vitest';
import { GoogleApiError } from '../../src/google/google-errors';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { ConflictHolderError, confirmWithReadBack, type ReadBackClock } from '../../src/google/read-back';
import { addOnTargetHub } from '../../src/provisioning/move/move-runner';
import type { ProvisioningStep, ProvisioningStepContext, StepFailure, StepResult } from '../../src/provisioning/steps/group.step';
import { FakeClock } from '../support/fake-google';

// PLAN-3/TK-40, DSN-1/RZ-27, RZ-40: bước thêm địa chỉ vào hub đích của lần chuyển thử lại khi hub cũ chưa nhả địa chỉ; đồng hồ giả lập.
const HUB1 = 'hub-1@inapps.net';
const HUB2 = 'hub-2@inapps.net';

const makeTimer = (clock: FakeClock): ReadBackClock & { sleeps: number[] } => {
  const sleeps: number[] = [];
  return { sleeps, now: clock.now, sleep: async (ms) => { sleeps.push(ms); clock.advance(ms); } };
};

// Bước `group` giả: trả lần lượt các kết quả cho trước, ghi lại ngữ cảnh mỗi lần chạy.
const scriptedStep = (outcomes: (StepFailure | 'done')[]): ProvisioningStep & { contexts: ProvisioningStepContext[] } => {
  const contexts: ProvisioningStepContext[] = [];
  return {
    name: 'group',
    contexts,
    run: async (ctx): Promise<StepResult> => {
      contexts.push(ctx);
      const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
      const next = outcomes.shift() ?? 'done';
      return next === 'done' ? { step: 'group', status: 'done', firstCallAt } : { step: 'group', status: 'failed', firstCallAt, failure: next };
    },
  };
};
const oldHubNotReleased: StepFailure = { kind: 'conflict', message: 'Bước "group" xung đột: không xác định được bên đang giữ địa chỉ' };

describe('chuyển hub: thử lại xung đột ở bước thêm vào hub đích (PLAN-3/TK-40)', () => {
  it('SPEC-2/AC-77 "chi@inapps.net" sang hub-2, hai lần thêm đầu xung đột vì hub-1 chưa nhả, lần thứ 3 đạt: không báo lỗi, xong ở phút thứ 1, không lệnh thêm nào tới hub-1', async () => {
    const clock = new FakeClock();
    const timer = makeTimer(clock);
    const start = clock.now();
    const step = scriptedStep([oldHubNotReleased, oldHubNotReleased, 'done']);

    const result = await addOnTargetHub(step, { flow: GOOGLE_FLOW.hub, address: 'chi@inapps.net', hubAddress: HUB2, clock: timer }, async () => true);

    expect(result.status).toBe('done');
    expect(step.contexts).toHaveLength(3);
    expect(step.contexts.every((ctx) => ctx.hubAddress === HUB2)).toBe(true);
    expect(step.contexts.some((ctx) => ctx.hubAddress === HUB1)).toBe(false);
    // Back-off: chờ tăng dần giữa các lần thử; mốc lần gọi đầu giữ nguyên.
    expect(timer.sleeps).toHaveLength(2);
    expect(timer.sleeps[1]!).toBeGreaterThan(timer.sleeps[0]!);
    expect(new Set(step.contexts.map((ctx) => ctx.firstCallAt)).size).toBe(1);
    expect(clock.now() - start).toBeLessThan(60_000);
  });

  it('SPEC-2/AC-77 hub cũ không nhả trong 10 phút: bước thêm thất bại khi hết hạn, không thử quá hạn', async () => {
    const clock = new FakeClock();
    const timer = makeTimer(clock);
    const start = clock.now();
    const step = scriptedStep(Array.from({ length: 1000 }, () => oldHubNotReleased));

    const result = await addOnTargetHub(step, { flow: GOOGLE_FLOW.hub, address: 'chi@inapps.net', hubAddress: HUB2, clock: timer }, async () => true);

    expect(result.status).toBe('failed');
    expect(clock.now() - start).toBe(600_000);
  });

  it('SPEC-2/AC-155 chuyển "hoa" sang hub-2 được thử lại; tạo mới "hoa2" trên hub-1 xung đột với hub-3: thất bại ngay, nêu hub-3', async () => {
    const clock = new FakeClock();
    const timer = makeTimer(clock);

    const move = scriptedStep([oldHubNotReleased, 'done']);
    const moved = await addOnTargetHub(move, { flow: GOOGLE_FLOW.hub, address: 'hoa@inapps.net', hubAddress: HUB2, clock: timer }, async () => true);
    expect(moved.status).toBe('done');
    expect(move.contexts).toHaveLength(2);

    // Đường cấp phát (không phải lần chuyển): không thử lại.
    let writes = 0;
    const sleepsBefore = timer.sleeps.length;
    const created = confirmWithReadBack(
      {
        name: 'group',
        write: async () => {
          writes += 1;
          throw new GoogleApiError({ status: 409, reason: 'duplicate' });
        },
        read: async () => true,
        conflict: { intendedHolder: HUB1, lookupHolder: async () => 'hub-3' },
      },
      clock.now(),
      { clock: timer },
    );
    await expect(created).rejects.toBeInstanceOf(ConflictHolderError);
    await expect(created).rejects.toThrow('hub-3');
    expect(writes).toBe(1);
    expect(timer.sleeps.length).toBe(sleepsBefore);
  });

  it('SPEC-2/AC-155 lần chuyển xung đột mà bên giữ không phải hub cũ: thất bại ngay, không thử lại', async () => {
    const clock = new FakeClock();
    const timer = makeTimer(clock);
    const step = scriptedStep([{ kind: 'conflict', message: 'Bước "group" xung đột: địa chỉ đang do workspace_user giữ', holder: 'workspace_user' }, 'done']);

    const result = await addOnTargetHub(step, { flow: GOOGLE_FLOW.hub, address: 'hoa@inapps.net', hubAddress: HUB2, clock: timer }, async () => false);

    expect(result.status).toBe('failed');
    expect(step.contexts).toHaveLength(1);
    expect(timer.sleeps).toEqual([]);
  });
});
