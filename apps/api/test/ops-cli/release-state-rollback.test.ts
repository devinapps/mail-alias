import { describe, expect, it } from 'vitest';
import {
  RELEASE_STATES,
  ReleaseStateMachine,
  ReleaseTransitionError,
  decideRollback,
  type ReleaseChange,
  type ReleaseRecord,
  type ReleaseRepository,
  type ReleaseState,
} from '../../src/ops-cli/release/release-state.machine';

// Bản ghi thử mang thêm version_id (DSN-1/DM-36) để test đọc "version live"; máy chỉ cần id, state, previousReleaseId,
// rolledBackOnce (DSN-1/DM-45).
interface TestRecord extends ReleaseRecord {
  versionId: string;
}

class MemoryReleaseRepository implements ReleaseRepository {
  readonly records = new Map<string, TestRecord>();
  readonly applied: ReleaseChange[][] = [];
  failOn: { method: 'find' | 'findLive' | 'findLiveCheckFailed' | 'apply'; nth: number; error: Error } | null = null;
  private readonly calls = { find: 0, findLive: 0, findLiveCheckFailed: 0, apply: 0 };
  staleOnApply = false;

  add(id: string, state: string, previousReleaseId: string | null = null, rolledBackOnce = false): TestRecord {
    const record = { id, state: state as ReleaseState, previousReleaseId, rolledBackOnce, versionId: id };
    this.records.set(id, record);
    return record;
  }

  async find(id: string): Promise<ReleaseRecord | null> {
    this.maybeFail('find');
    return this.records.get(id) ?? null;
  }

  async findLive(): Promise<ReleaseRecord | null> {
    this.maybeFail('findLive');
    return [...this.records.values()].find((record) => record.state === 'live') ?? null;
  }

  async findLiveCheckFailed(): Promise<ReleaseRecord | null> {
    this.maybeFail('findLiveCheckFailed');
    return [...this.records.values()].find((record) => record.state === 'live_check_failed') ?? null;
  }

  async apply(changes: readonly ReleaseChange[]): Promise<boolean> {
    this.maybeFail('apply');
    if (this.staleOnApply) return false;
    for (const change of changes) {
      if (this.records.get(change.id)?.state !== change.from) return false;
    }
    this.applied.push([...changes]);
    for (const change of changes) {
      const record = this.records.get(change.id) as TestRecord;
      record.state = change.to;
      if (change.previousReleaseId !== undefined) record.previousReleaseId = change.previousReleaseId;
      if (change.rolledBackOnce !== undefined) record.rolledBackOnce = change.rolledBackOnce;
    }
    return true;
  }

  private maybeFail(method: 'find' | 'findLive' | 'findLiveCheckFailed' | 'apply'): void {
    this.calls[method] += 1;
    if (this.failOn?.method === method && this.failOn.nth === this.calls[method]) throw this.failOn.error;
  }

  state(id: string): string | undefined {
    return this.records.get(id)?.state;
  }

  // Version live: version của bản đang ở live (SPEC-4/AC-04).
  liveVersion(): string | undefined {
    return [...this.records.values()].find((record) => record.state === 'live')?.versionId;
  }

  snapshot(): string {
    return JSON.stringify([...this.records.values()]);
  }
}

async function rejection(promise: Promise<unknown>): Promise<ReleaseTransitionError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ReleaseTransitionError);
    return error as ReleaseTransitionError;
  }
  throw new Error('expected a rejection');
}

const ROLLBACK = { event: 'rollback' } as const;

// Đưa một bản build mới lên live bằng các sự kiện thật (X-01, X-03, X-07); các kịch bản dưới đây dựng trạng thái bằng
// máy chứ không gán tay, để `previous_release_id` và `rolled_back_once` do chính máy ghi.
async function releaseLive(machine: ReleaseStateMachine, repo: MemoryReleaseRepository, id: string): Promise<void> {
  repo.add(id, 'built');
  await machine.apply(id, { event: 'run_staging', staging_ok: true });
  await machine.apply(id, { event: 'deploy_production', deploy_ok: true, live_check_ok: true });
}

// Như trên nhưng kiểm live lỗi (X-04): bản mới ở "live, kiểm lỗi", bản live trước vẫn ở live.
async function releaseLiveCheckFailed(
  machine: ReleaseStateMachine,
  repo: MemoryReleaseRepository,
  id: string,
): Promise<void> {
  repo.add(id, 'built');
  await machine.apply(id, { event: 'run_staging', staging_ok: true });
  await machine.apply(id, { event: 'deploy_production', deploy_ok: true, live_check_ok: false });
}

describe('release state machine, rollback direction', () => {
  it('SPEC-4/AC-63 v3 live, v2 is the release that went live right before, v1 older than v2: rollback to v1 is refused and live version stays v3', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    await releaseLive(machine, repo, 'v2');
    await releaseLive(machine, repo, 'v3');
    expect(repo.records.get('v3')?.previousReleaseId).toBe('v2');
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v3', { event: 'rollback', target_release_id: 'v1' }));

    expect(error.code).toBe('transition_forbidden');
    expect(repo.liveVersion()).toBe('v3');
    expect(repo.snapshot()).toBe(before);
    expect(repo.applied).toHaveLength(6);
  });

  it('SPEC-4/AC-63 only the previous release is a valid target: naming v2 explicitly rolls back to v2', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    await releaseLive(machine, repo, 'v2');
    await releaseLive(machine, repo, 'v3');

    const result = await machine.apply('v3', { event: 'rollback', target_release_id: 'v2' });

    expect(result).toMatchObject({ releaseId: 'v3', from: 'live', to: 'rolled_back', restoredReleaseId: 'v2' });
    expect(repo.liveVersion()).toBe('v2');
    expect(repo.state('v1')).toBe('replaced');
  });

  it('SPEC-4/AC-91 v2 live_check_failed, v1 is the previous of v2 and still live: rollback gives v2 rolled_back, v1 live and live version v1', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);

    const result = await machine.apply('v2', ROLLBACK);

    // X-10; v1 giữ live (ô "đích khi bản S-08 bị rollback: giữ S-03").
    expect(result).toEqual({ releaseId: 'v2', from: 'live_check_failed', to: 'rolled_back', restoredReleaseId: 'v1' });
    expect(repo.state('v2')).toBe('rolled_back');
    expect(repo.state('v1')).toBe('live');
    expect(repo.liveVersion()).toBe('v1');
    // Một lần ghi duy nhất, và v1 (giữ live) không có dòng ghi.
    expect(repo.applied).toEqual([[{ id: 'v2', from: 'live_check_failed', to: 'rolled_back' }]]);
  });

  it('SPEC-4/AC-97 v2 failed at the production deploy step, v3 rolled_back: promoting v2 and then v3 again is refused, live version unchanged, only a new build through staging can be promoted', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    repo.add('v2', 'passed_staging');
    await machine.apply('v2', { event: 'deploy_production', deploy_ok: false });
    await releaseLive(machine, repo, 'v3');
    await machine.apply('v3', ROLLBACK);
    expect(repo.state('v2')).toBe('failed');
    expect(repo.state('v3')).toBe('rolled_back');
    expect(repo.liveVersion()).toBe('v1');
    const before = repo.snapshot();
    const promote = { event: 'deploy_production', deploy_ok: true, live_check_ok: true } as const;

    expect((await rejection(machine.apply('v2', promote))).code).toBe('transition_forbidden');
    expect((await rejection(machine.apply('v3', promote))).code).toBe('transition_forbidden');

    expect(repo.liveVersion()).toBe('v1');
    expect(repo.snapshot()).toBe(before);

    // Một bản build mới (built) chưa qua staging cũng không lên production được (R-01); qua staging rồi thì được.
    repo.add('v4', 'built');
    expect((await rejection(machine.apply('v4', promote))).code).toBe('transition_forbidden');
    await machine.apply('v4', { event: 'run_staging', staging_ok: true });
    await machine.apply('v4', promote);
    expect(repo.liveVersion()).toBe('v4');
  });

  it('SPEC-4/AC-98 v2 rolled back to v1 (v1 live, v2 rolled_back), v0 went live right before v1 and is replaced: rolling back again is refused, live version stays v1 and v0 stays replaced', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v0');
    await releaseLive(machine, repo, 'v1');
    await releaseLive(machine, repo, 'v2');
    await machine.apply('v2', ROLLBACK);
    expect(repo.state('v1')).toBe('live');
    expect(repo.state('v2')).toBe('rolled_back');
    expect(repo.state('v0')).toBe('replaced');
    expect(repo.records.get('v1')?.previousReleaseId).toBe('v0');
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v1', ROLLBACK));

    expect(error.code).toBe('transition_forbidden');
    expect(repo.liveVersion()).toBe('v1');
    expect(repo.state('v0')).toBe('replaced');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/AC-113 v1 is the first release and is live: rollback is refused and v1 stays live', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    expect(repo.records.get('v1')?.previousReleaseId).toBeNull();
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v1', ROLLBACK));

    expect(error.code).toBe('transition_forbidden');
    expect(repo.state('v1')).toBe('live');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/AC-114 v1 is the first release and is live_check_failed: rollback is refused and v1 stays live_check_failed', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLiveCheckFailed(machine, repo, 'v1');
    expect(repo.records.get('v1')?.previousReleaseId).toBeNull();
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v1', ROLLBACK));

    expect(error.code).toBe('transition_forbidden');
    expect(repo.state('v1')).toBe('live_check_failed');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/AC-115 v1 replaced, v2 rolled back to v1, then v3 live and passed live check (v1 replaced): rollback v3 gives v3 rolled_back, v1 live because v2 was rolled back, previous of v3 is v1, live version v1', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    await releaseLive(machine, repo, 'v2');
    await machine.apply('v2', ROLLBACK);
    await releaseLive(machine, repo, 'v3');
    expect(repo.state('v1')).toBe('replaced');
    expect(repo.state('v2')).toBe('rolled_back');
    // T-11: bản trước của v3 là v1 chứ không phải v2 (đã rolled back).
    expect(repo.records.get('v3')?.previousReleaseId).toBe('v1');

    const result = await machine.apply('v3', ROLLBACK);

    expect(result).toMatchObject({ from: 'live', to: 'rolled_back', restoredReleaseId: 'v1' });
    expect(repo.state('v3')).toBe('rolled_back');
    expect(repo.state('v1')).toBe('live');
    expect(repo.state('v2')).toBe('rolled_back');
    expect(repo.records.get('v3')?.previousReleaseId).toBe('v1');
    expect(repo.liveVersion()).toBe('v1');
  });

  it('SPEC-4/AC-116 (only the case where v1 is the first release; SPEC lets v1 with a previous be rolled back again, see the AC-137 grid reading below) v1 live, v2 live_check_failed: rollback gives v2 rolled_back, v1 live and live version v1; rolling back again right after is refused', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    await releaseLiveCheckFailed(machine, repo, 'v2');

    await machine.apply('v2', ROLLBACK);

    expect(repo.state('v2')).toBe('rolled_back');
    expect(repo.state('v1')).toBe('live');
    expect(repo.liveVersion()).toBe('v1');
    const before = repo.snapshot();
    // v1 là bản phát hành đầu tiên nên không có bản trước (R-03); v2 đã rolled back thì không còn là bản được rollback.
    expect((await rejection(machine.apply('v1', ROLLBACK))).code).toBe('transition_forbidden');
    expect((await rejection(machine.apply('v2', ROLLBACK))).code).toBe('transition_forbidden');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/AC-129 v1 replaced, v2 live (passed live check): rollback gives v2 rolled_back, v1 live and live version v1', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'replaced');
    repo.add('v2', 'live', 'v1');
    const machine = new ReleaseStateMachine(repo);

    const result = await machine.apply('v2', ROLLBACK);

    // X-05 và X-06 trong một lần ghi; X-05 đặt rolled_back_once trên bản được khôi phục (DSN-1/RZ-79).
    expect(result).toEqual({ releaseId: 'v2', from: 'live', to: 'rolled_back', restoredReleaseId: 'v1' });
    expect(repo.state('v2')).toBe('rolled_back');
    expect(repo.state('v1')).toBe('live');
    expect(repo.liveVersion()).toBe('v1');
    expect(repo.applied).toEqual([
      [
        { id: 'v2', from: 'live', to: 'rolled_back' },
        { id: 'v1', from: 'replaced', to: 'live', rolledBackOnce: true },
      ],
    ]);
  });

  it('SPEC-4/AC-130 v2 rolled back to v1 (v1 live), v3 on production and live_check_failed: rollback gives v3 rolled_back, v1 stays live and live version v1', async () => {
    const repo = new MemoryReleaseRepository();
    const machine = new ReleaseStateMachine(repo);
    await releaseLive(machine, repo, 'v1');
    await releaseLive(machine, repo, 'v2');
    await machine.apply('v2', ROLLBACK);
    await releaseLiveCheckFailed(machine, repo, 'v3');
    expect(repo.records.get('v3')?.previousReleaseId).toBe('v1');

    const result = await machine.apply('v3', ROLLBACK);

    // X-10 cố ý không có `not restored`: v1 đã có một lần rollback (restored) mà v3 vẫn rollback được.
    expect(result).toMatchObject({ from: 'live_check_failed', to: 'rolled_back', restoredReleaseId: 'v1' });
    expect(repo.state('v3')).toBe('rolled_back');
    expect(repo.state('v1')).toBe('live');
    expect(repo.liveVersion()).toBe('v1');
  });

  it('SPEC-4/AC-136 v1 replaced, v2 live and rolled back to v1, v3 live_check_failed and rolled back to v1: rolling back again is refused and live version stays v1', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'replaced');
    repo.add('v2', 'live', 'v1');
    const machine = new ReleaseStateMachine(repo);
    await machine.apply('v2', ROLLBACK);
    await releaseLiveCheckFailed(machine, repo, 'v3');
    await machine.apply('v3', ROLLBACK);
    expect(repo.state('v1')).toBe('live');
    expect(repo.state('v3')).toBe('rolled_back');
    // v1 từng có thêm một bản trước, để chứng minh lần từ chối là do `restored` chứ không do thiếu bản trước.
    repo.records.get('v1')!.previousReleaseId = 'v0';
    repo.add('v0', 'replaced');
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v1', ROLLBACK));

    expect(error.code).toBe('transition_forbidden');
    expect(repo.liveVersion()).toBe('v1');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/AC-137 v1 replaced, v2 live_check_failed rolled back to v1, v3 live and passed live check: rollback v3 gives v3 rolled_back and v1 live; the rollback from live_check_failed did not count as restored', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v0', 'replaced');
    repo.add('v1', 'replaced', 'v0');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);

    await machine.apply('v2', ROLLBACK);

    expect(repo.state('v1')).toBe('live');
    // X-10 không đặt rolled_back_once: v1 chưa restored.
    expect(repo.records.get('v1')?.rolledBackOnce).toBe(false);
    expect(repo.applied).toEqual([
      [
        { id: 'v2', from: 'live_check_failed', to: 'rolled_back' },
        { id: 'v1', from: 'replaced', to: 'live' },
      ],
    ]);

    await releaseLive(machine, repo, 'v3');
    expect(repo.state('v1')).toBe('replaced');
    const result = await machine.apply('v3', ROLLBACK);

    expect(result).toMatchObject({ from: 'live', to: 'rolled_back', restoredReleaseId: 'v1' });
    expect(repo.state('v3')).toBe('rolled_back');
    expect(repo.state('v1')).toBe('live');
    expect(repo.liveVersion()).toBe('v1');
  });

  // Cách đọc theo lưới SPEC-4 mục 4 và AC-137 (rollback từ "live, kiểm lỗi" không tính là restored): bản live được giữ lại
  // vẫn rollback được về bản trước của nó. AC-116 và AC-98 đọc khác đi; chờ owner xác nhận mâu thuẫn trong SPEC.
  it('SPEC-4/AC-137 a live release rolled back from live_check_failed can itself be rolled back to its previous (not restored)', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v0', 'replaced');
    repo.add('v1', 'live', 'v0');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);
    await machine.apply('v2', ROLLBACK);

    const result = await machine.apply('v1', ROLLBACK);

    expect(result).toMatchObject({ releaseId: 'v1', from: 'live', to: 'rolled_back', restoredReleaseId: 'v0' });
    expect(repo.liveVersion()).toBe('v0');
  });

  it('SPEC-4/R-03 a rollback that targets a live release rather than the previous of the serving one is refused', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    expect((await rejection(machine.apply('v2', { event: 'rollback', target_release_id: 'v2' }))).code).toBe(
      'transition_forbidden',
    );
    expect((await rejection(machine.apply('v2', { event: 'rollback', target_release_id: 'ghost' }))).code).toBe(
      'transition_forbidden',
    );
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/R-03 a release that is not the one serving production (replaced, rolled_back, failed, built, passed_staging) cannot be the subject of a rollback', async () => {
    for (const state of ['built', 'passed_staging', 'failed', 'rolled_back', 'replaced']) {
      const repo = new MemoryReleaseRepository();
      repo.add('v0', 'replaced');
      repo.add('r', state, 'v0');
      const machine = new ReleaseStateMachine(repo);
      const before = repo.snapshot();

      expect((await rejection(machine.apply('r', ROLLBACK))).code).toBe('transition_forbidden');
      expect((await rejection(machine.apply('r', { event: 'rollback', target_release_id: 'v0' }))).code).toBe(
        'transition_forbidden',
      );
      expect(repo.snapshot()).toBe(before);
    }
  });

  // Dữ liệu bất nhất: bản trước của bản bị rollback ở trạng thái mà lưới không cho làm đích (bản trước thật chỉ có thể
  // là live, hoặc replaced khi bản S-08 hay S-03 được rollback).
  it.each(['built', 'passed_staging', 'live_check_failed', 'failed', 'rolled_back'] as const)(
    'SPEC-4/R-03 the previous release is %s: the rollback is refused with previous_release_invalid and nothing changes',
    async (state) => {
      const repo = new MemoryReleaseRepository();
      repo.add('p', state);
      repo.add('s', 'live_check_failed', 'p');
      const machine = new ReleaseStateMachine(repo);
      const before = repo.snapshot();

      const error = await rejection(machine.apply('s', ROLLBACK));

      expect(error.code).toBe('previous_release_invalid');
      expect(repo.snapshot()).toBe(before);
    },
  );

  it('SPEC-4/R-03 a dangling previous release refuses the rollback with previous_release_invalid', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('s', 'live', 'ghost');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    expect((await rejection(machine.apply('s', ROLLBACK))).code).toBe('previous_release_invalid');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/R-02 two releases at live at once (the previous of a live release is live) is inconsistent: refused with previous_release_invalid', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('p', 'live');
    repo.add('s', 'live', 'p');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    expect((await rejection(machine.apply('s', ROLLBACK))).code).toBe('previous_release_invalid');
    expect(repo.snapshot()).toBe(before);
  });
});

// Lưới SPEC-4 mục 4, cột "rollback" (X-05, X-06, X-10) theo ba guard has_previous, is_previous, restored.
// 'forbidden' = từ chối; 'unchanged' = "đích khi bản S-08 bị rollback: giữ S-03"; còn lại là trạng thái mới.
type Cell = 'forbidden' | 'unchanged' | ReleaseState;
interface Guards {
  has_previous: boolean;
  is_previous: boolean;
  restored: boolean;
}

const COMBOS: Guards[] = [false, true].flatMap((has_previous) =>
  [false, true].flatMap((is_previous) => [false, true].map((restored) => ({ has_previous, is_previous, restored }))),
);

// Mỗi trạng thái liệt kê rõ các tổ hợp guard không bị cấm; tổ hợp còn lại là "từ chối".
const ALLOWED: Record<ReleaseState, { when: (g: Guards) => boolean; to: Cell }[]> = {
  built: [],
  passed_staging: [],
  // X-05: has_previous and not restored (và không phải đích); đích của bản S-08: giữ live.
  live: [
    { when: (g) => g.has_previous && !g.is_previous && !g.restored, to: 'rolled_back' },
    { when: (g) => g.is_previous, to: 'unchanged' },
  ],
  // X-10: has_previous, kể cả khi restored.
  live_check_failed: [{ when: (g) => g.has_previous && !g.is_previous, to: 'rolled_back' }],
  failed: [],
  rolled_back: [],
  // X-06: is_previous.
  replaced: [{ when: (g) => g.is_previous, to: 'live' }],
};

function expectedCell(state: ReleaseState, guards: Guards): Cell {
  return ALLOWED[state].find((rule) => rule.when(guards))?.to ?? 'forbidden';
}

describe('release state machine, rollback grid (SPEC-4 mục 4, DSN-1/DM-45)', () => {
  const cases = RELEASE_STATES.flatMap((state) =>
    COMBOS.map((guards) => ({
      state,
      ...guards,
      expected: expectedCell(state, guards),
    })),
  );

  it('SPEC-4/R-03 the grid covers 7 states x 8 guard combinations', () => {
    expect(cases).toHaveLength(56);
    // Mỗi trạng thái có đúng các ô không-bị-cấm như lưới SPEC-4 mục 4.
    const open = (state: ReleaseState) => cases.filter((c) => c.state === state && c.expected !== 'forbidden').length;
    expect(RELEASE_STATES.map(open)).toEqual([0, 0, 5, 2, 0, 0, 4]);
  });

  it.each(cases)(
    'SPEC-4/R-03 grid cell $state x rollback [has_previous=$has_previous is_previous=$is_previous restored=$restored] -> $expected',
    ({ state, expected, has_previous, is_previous, restored }) => {
      const decision = decideRollback(state, { has_previous, is_previous, restored });

      if (expected === 'forbidden') {
        expect(decision).toEqual({ ok: false, code: 'transition_forbidden' });
      } else if (expected === 'unchanged') {
        expect(decision).toEqual({ ok: true, to: state });
      } else {
        expect(decision).toEqual({ ok: true, to: expected });
      }
    },
  );

  it('SPEC-4/R-03 X-05 needs has_previous and not restored; X-10 needs only has_previous; X-06 needs is_previous', () => {
    expect(decideRollback('live', { has_previous: true, is_previous: false, restored: false })).toEqual({
      ok: true,
      to: 'rolled_back',
    });
    expect(decideRollback('live', { has_previous: true, is_previous: false, restored: true })).toMatchObject({
      ok: false,
    });
    expect(decideRollback('live', { has_previous: false, is_previous: false, restored: false })).toMatchObject({
      ok: false,
    });
    expect(decideRollback('live_check_failed', { has_previous: true, is_previous: false, restored: true })).toEqual({
      ok: true,
      to: 'rolled_back',
    });
    expect(decideRollback('live_check_failed', { has_previous: false, is_previous: false, restored: false })).toMatchObject(
      { ok: false },
    );
    expect(decideRollback('replaced', { has_previous: false, is_previous: true, restored: true })).toEqual({
      ok: true,
      to: 'live',
    });
    expect(decideRollback('replaced', { has_previous: true, is_previous: false, restored: false })).toMatchObject({
      ok: false,
    });
  });

  // Cùng lưới, qua máy (kho tiêm vào): bản ghi chủ thể ở mỗi trạng thái, có bản trước `p` ở replaced, chưa restored.
  it.each(RELEASE_STATES.map((state) => ({ state, to: state === 'live' || state === 'live_check_failed' ? 'rolled_back' : 'forbidden' })))(
    'SPEC-4/R-03 machine: a release at $state with a previous release and no earlier rollback -> $to',
    async ({ state, to }) => {
      const repo = new MemoryReleaseRepository();
      repo.add('p', 'replaced');
      repo.add('r', state, 'p');
      const machine = new ReleaseStateMachine(repo);
      const before = repo.snapshot();

      const outcome = machine.apply('r', ROLLBACK);

      if (to === 'forbidden') {
        expect((await rejection(outcome)).code).toBe('transition_forbidden');
        expect(repo.snapshot()).toBe(before);
        expect(repo.applied).toEqual([]);
      } else {
        await expect(outcome).resolves.toMatchObject({ from: state, to, restoredReleaseId: 'p' });
        expect(repo.state('r')).toBe('rolled_back');
        expect(repo.state('p')).toBe('live');
      }
    },
  );

  it('SPEC-4/R-03 machine: restored comes from rolled_back_once of the live release (false: not restored, true: restored)', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('p', 'replaced');
    repo.add('r', 'live', 'p', false);
    await expect(new ReleaseStateMachine(repo).apply('r', ROLLBACK)).resolves.toMatchObject({ to: 'rolled_back' });

    const restored = new MemoryReleaseRepository();
    restored.add('p', 'replaced');
    restored.add('r', 'live', 'p', true);
    expect((await rejection(new ReleaseStateMachine(restored).apply('r', ROLLBACK))).code).toBe('transition_forbidden');
  });

  it.each(['live', 'live_check_failed'] as const)(
    'SPEC-4/R-03 fail-closed: a %s release whose rolled_back_once is missing or not a boolean is refused with repository_failed (the repository broke its contract)',
    async (state) => {
      for (const flag of [undefined, null, 'false', 0, 1, 'true']) {
        const repo = new MemoryReleaseRepository();
        repo.add('p', 'replaced');
        repo.add('r', state, 'p');
        (repo.records.get('r') as { rolledBackOnce?: unknown }).rolledBackOnce = flag;
        const machine = new ReleaseStateMachine(repo);
        const before = repo.snapshot();

        expect((await rejection(machine.apply('r', ROLLBACK))).code).toBe('repository_failed');
        expect(repo.snapshot()).toBe(before);
        expect(repo.applied).toEqual([]);
      }
    },
  );

  it('SPEC-4/R-03 machine: restored does not block live_check_failed (X-10 has no `not restored`)', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('p', 'live', null, true);
    repo.add('r', 'live_check_failed', 'p');
    const machine = new ReleaseStateMachine(repo);

    await expect(machine.apply('r', ROLLBACK)).resolves.toMatchObject({ to: 'rolled_back', restoredReleaseId: 'p' });
    // Bản được giữ live vẫn restored: X-10 không xoá dấu.
    expect(repo.records.get('p')?.rolledBackOnce).toBe(true);
  });

  it('SPEC-4/R-03 has_previous is a non-empty string: an undefined or empty previous_release_id means there is no previous release', async () => {
    for (const state of ['live', 'live_check_failed'] as const) {
      for (const previous of [undefined, '', null]) {
        const repo = new MemoryReleaseRepository();
        repo.add('p', 'replaced');
        repo.add('r', state, 'p');
        (repo.records.get('r') as { previousReleaseId?: unknown }).previousReleaseId = previous;
        const before = repo.snapshot();

        expect((await rejection(new ReleaseStateMachine(repo).apply('r', ROLLBACK))).code).toBe('transition_forbidden');
        expect((await rejection(new ReleaseStateMachine(repo).apply('r', { event: 'rollback', target_release_id: 'p' }))).code).toBe(
          'transition_forbidden',
        );
        expect(repo.snapshot()).toBe(before);
        expect(repo.applied).toEqual([]);
      }
    }
  });

  // SPEC-4 mục 4: rollback áp dụng cho bản đang phục vụ production, là bản live_check_failed nếu có, không thì bản live.
  it('SPEC-4/R-03 while a release is live_check_failed, rolling back the live release is refused and nothing changes; rolling back the live_check_failed one works', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v0', 'replaced');
    repo.add('v1', 'live', 'v0');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v1', ROLLBACK));

    expect(error.code).toBe('transition_forbidden');
    expect((await rejection(machine.apply('v1', { event: 'rollback', target_release_id: 'v0' }))).code).toBe(
      'transition_forbidden',
    );
    expect(repo.snapshot()).toBe(before);
    expect(repo.applied).toEqual([]);

    await expect(machine.apply('v2', ROLLBACK)).resolves.toMatchObject({ to: 'rolled_back', restoredReleaseId: 'v1' });
    expect(repo.liveVersion()).toBe('v1');
  });

  it('SPEC-4/R-03 fail-closed: the pure decision refuses guards that are truthy but not boolean true or false', () => {
    const decide = (guards: unknown) => decideRollback('live', guards as never);
    expect(decide({ has_previous: 1, is_previous: false, restored: false })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(decide({ has_previous: true, is_previous: 'false', restored: false })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(decide({ has_previous: true, is_previous: false })).toEqual({ ok: false, code: 'invalid_input' });
    expect(decide(null)).toEqual({ ok: false, code: 'invalid_input' });
    expect(decideRollback('outdated' as ReleaseState, { has_previous: true, is_previous: true, restored: false })).toEqual({
      ok: false,
      code: 'unknown_state',
    });
  });

  it.each([
    ['a target_release_id that is not a string', { event: 'rollback', target_release_id: 5 }],
    ['an empty target_release_id', { event: 'rollback', target_release_id: '' }],
    ['a null target_release_id', { event: 'rollback', target_release_id: null }],
    ['an extra field', { event: 'rollback', force: true }],
    ['a guard passed from outside', { event: 'rollback', restored: false }],
    ['an array', []],
  ])('SPEC-4/R-03 fail-closed: a rollback event with %s is refused with invalid_input', async (_label, input) => {
    const repo = new MemoryReleaseRepository();
    repo.add('p', 'replaced');
    repo.add('r', 'live', 'p');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    expect((await rejection(machine.apply('r', input))).code).toBe('invalid_input');
    expect(repo.snapshot()).toBe(before);
    expect(repo.applied).toEqual([]);
  });

  it('SPEC-4/R-03 fail-closed: a release that is not found, an id that is not a string, and a state that is not one of the seven are refused', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('r', 'live', null);
    const machine = new ReleaseStateMachine(repo);

    expect((await rejection(machine.apply('missing', ROLLBACK))).code).toBe('release_not_found');
    for (const id of ['', undefined, null, 5]) {
      expect((await rejection(machine.apply(id as unknown as string, ROLLBACK))).code).toBe('invalid_input');
    }
    for (const state of ['', 'LIVE', 'outdated', 'live, kiểm lỗi', undefined, 7]) {
      repo.add('s', state as unknown as string, 'r');
      expect((await rejection(machine.apply('s', ROLLBACK))).code).toBe('unknown_state');
    }
  });

  it('SPEC-4/R-03 a concurrent change (compare-and-set refused by the repository) and a truthy non-true answer are refused with concurrent_change', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('p', 'replaced');
    repo.add('r', 'live', 'p');
    repo.staleOnApply = true;
    const machine = new ReleaseStateMachine(repo);

    expect((await rejection(machine.apply('r', ROLLBACK))).code).toBe('concurrent_change');
    expect(repo.state('r')).toBe('live');
    expect(repo.state('p')).toBe('replaced');

    repo.staleOnApply = false;
    repo.apply = async () => 1 as unknown as boolean;
    expect((await rejection(machine.apply('r', ROLLBACK))).code).toBe('concurrent_change');
  });

  it.each([
    { method: 'find', nth: 1 },
    { method: 'find', nth: 2 },
    { method: 'findLiveCheckFailed', nth: 1 },
    { method: 'apply', nth: 1 },
  ] as const)(
    'SPEC-4/R-03 a failure of repository.$method (call $nth) is refused with repository_failed and leaks no internal detail',
    async ({ method, nth }) => {
      const repo = new MemoryReleaseRepository();
      repo.add('p', 'replaced');
      repo.add('r', 'live', 'p');
      repo.failOn = { method, nth, error: new Error('connect ECONNREFUSED postgres://user:hunter2@db.internal:5432/app') };
      const machine = new ReleaseStateMachine(repo);
      const before = repo.snapshot();

      const error = await rejection(machine.apply('r', ROLLBACK));

      expect(error.code).toBe('repository_failed');
      const surface = `${error.message} ${error.stack ?? ''} ${JSON.stringify(error)} ${String(error.cause ?? '')}`;
      expect(surface).not.toContain('hunter2');
      expect(surface).not.toContain('db.internal');
      expect(repo.snapshot()).toBe(before);
    },
  );

  it('SPEC-4/R-03 refusal messages are fixed sentences that never echo the release ids', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('secret-release-id', 'live', null);
    const machine = new ReleaseStateMachine(repo);

    const forbidden = await rejection(machine.apply('secret-release-id', ROLLBACK));
    const missing = await rejection(machine.apply('hunter2-id', ROLLBACK));
    const badTarget = await rejection(machine.apply('secret-release-id', { event: 'rollback', target_release_id: 7 }));

    for (const error of [forbidden, missing, badTarget]) {
      expect(error.message).not.toMatch(/secret-release-id|hunter2|live|rollback/);
    }
  });
});
