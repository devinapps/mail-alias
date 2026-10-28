import { describe, expect, it } from 'vitest';
import {
  FORWARD_EVENTS,
  RELEASE_STATES,
  ReleaseStateMachine,
  ReleaseTransitionError,
  decideForward,
  parseForwardEvent,
  type ReleaseChange,
  type ReleaseRecord,
  type ReleaseRepository,
  type ReleaseState,
} from '../../src/ops-cli/release/release-state.machine';

// Bản ghi thử mang thêm version_id (DSN-1/DM-36) để test đọc "version live"; máy chỉ cần id, state, previousReleaseId.
interface TestRecord extends ReleaseRecord {
  versionId: string;
}

class MemoryReleaseRepository implements ReleaseRepository {
  readonly records = new Map<string, TestRecord>();
  readonly applied: ReleaseChange[][] = [];
  // Chỉ đúng một phương thức (và lần gọi thứ `nth` của nó) ném lỗi.
  failOn: { method: 'find' | 'findLive' | 'apply'; nth: number; error: Error } | null = null;
  private readonly calls = { find: 0, findLive: 0, apply: 0 };
  staleOnApply = false;

  add(id: string, state: string, previousReleaseId: string | null = null): TestRecord {
    const record = { id, state: state as ReleaseState, previousReleaseId, rolledBackOnce: false, versionId: id };
    this.records.set(id, record);
    return record;
  }

  async find(id: string): Promise<ReleaseRecord | null> {
    this.maybeFail('find');
    return this.records.get(id) ?? null;
  }

  async findLiveCheckFailed(): Promise<ReleaseRecord | null> {
    return [...this.records.values()].find((record) => record.state === 'live_check_failed') ?? null;
  }

  async findLive(): Promise<ReleaseRecord | null> {
    this.maybeFail('findLive');
    return [...this.records.values()].find((record) => record.state === 'live') ?? null;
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
    }
    return true;
  }

  private maybeFail(method: 'find' | 'findLive' | 'apply'): void {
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

describe('release state machine, forward direction', () => {
  it('SPEC-4/AC-02 release at built, staging not run: promote to production is refused and it stays built', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('2026.11.01-1', 'built');
    const machine = new ReleaseStateMachine(repo);

    const error = await rejection(
      machine.apply('2026.11.01-1', { event: 'deploy_production', deploy_ok: true, live_check_ok: true }),
    );

    expect(error.code).toBe('transition_forbidden');
    expect(repo.state('2026.11.01-1')).toBe('built');
    expect(repo.applied).toEqual([]);
  });

  it('SPEC-4/AC-04 v1 live, v2 passed all staging steps: v2 promoted and live check ok gives live version v2 and v1 replaced', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('2026.10.30-1', 'live');
    repo.add('2026.11.01-1', 'built');
    const machine = new ReleaseStateMachine(repo);

    // X-01
    const staged = await machine.apply('2026.11.01-1', { event: 'run_staging', staging_ok: true });
    expect(staged).toMatchObject({ releaseId: '2026.11.01-1', from: 'built', to: 'passed_staging' });
    expect(repo.liveVersion()).toBe('2026.10.30-1');

    // X-03 và X-07
    const promoted = await machine.apply('2026.11.01-1', {
      event: 'deploy_production',
      deploy_ok: true,
      live_check_ok: true,
    });

    expect(promoted).toMatchObject({ releaseId: '2026.11.01-1', from: 'passed_staging', to: 'live' });
    expect(repo.liveVersion()).toBe('2026.11.01-1');
    expect(repo.state('2026.11.01-1')).toBe('live');
    expect(repo.state('2026.10.30-1')).toBe('replaced');
    expect(repo.records.get('2026.11.01-1')?.previousReleaseId).toBe('2026.10.30-1');
  });

  it('SPEC-4/AC-04 the first release has no previous: it goes live with previous null and nothing is replaced', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'passed_staging');
    const machine = new ReleaseStateMachine(repo);

    await machine.apply('v1', { event: 'deploy_production', deploy_ok: true, live_check_ok: true });

    expect(repo.state('v1')).toBe('live');
    expect(repo.records.get('v1')?.previousReleaseId).toBeNull();
  });

  it('SPEC-4/AC-08 release failed at the production deploy step: deploying it again is refused and live version does not change', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    repo.add('v2', 'passed_staging', null);
    const machine = new ReleaseStateMachine(repo);

    // X-09: bước triển khai production lỗi -> failed, bản live không đổi.
    const failed = await machine.apply('v2', { event: 'deploy_production', deploy_ok: false });
    expect(failed).toMatchObject({ from: 'passed_staging', to: 'failed' });
    expect(repo.state('v1')).toBe('live');
    expect(repo.liveVersion()).toBe('v1');
    const before = repo.snapshot();

    const error = await rejection(
      machine.apply('v2', { event: 'deploy_production', deploy_ok: true, live_check_ok: true }),
    );

    expect(error.code).toBe('transition_forbidden');
    expect(repo.state('v2')).toBe('failed');
    expect(repo.liveVersion()).toBe('v1');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/AC-108 v1 live, v2 promoted and live check fails: v2 is live_check_failed, v1 still live and is the previous of v2', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    repo.add('v2', 'passed_staging');
    const machine = new ReleaseStateMachine(repo);

    const result = await machine.apply('v2', { event: 'deploy_production', deploy_ok: true, live_check_ok: false });

    expect(result).toMatchObject({ from: 'passed_staging', to: 'live_check_failed' });
    expect(repo.state('v2')).toBe('live_check_failed');
    expect(repo.state('v1')).toBe('live');
    expect(repo.records.get('v2')?.previousReleaseId).toBe('v1');
  });

  it('SPEC-4/AC-109 v1 live, v2 live_check_failed: rerun live check passes gives v2 live, v1 replaced and live version v2', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);

    const result = await machine.apply('v2', { event: 'rerun_live_check', live_check_ok: true });

    expect(result).toMatchObject({ from: 'live_check_failed', to: 'live' });
    expect(repo.state('v2')).toBe('live');
    expect(repo.state('v1')).toBe('replaced');
    expect(repo.liveVersion()).toBe('v2');
    // Cả hai thay đổi trong một lần ghi.
    expect(repo.applied).toHaveLength(1);
  });

  it('SPEC-4/AC-109 the previous release is left alone when it was already rolled back or failed (grid: newer release passes = unchanged)', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'rolled_back');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);

    await machine.apply('v2', { event: 'rerun_live_check', live_check_ok: true });

    expect(repo.state('v2')).toBe('live');
    expect(repo.state('v1')).toBe('rolled_back');
    // Chỉ một thay đổi, của v2: bản trước "không đổi" thì không có dòng ghi nào cho nó.
    expect(repo.applied).toHaveLength(1);
    expect(repo.applied[0]).toEqual([{ id: 'v2', from: 'live_check_failed', to: 'live' }]);
  });

  it('SPEC-4/AC-110 v2 live_check_failed: rerun live check fails again leaves v2 live_check_failed, v1 live and no automatic rollback', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    const result = await machine.apply('v2', { event: 'rerun_live_check', live_check_ok: false });

    expect(result).toMatchObject({ from: 'live_check_failed', to: 'live_check_failed' });
    expect(repo.state('v2')).toBe('live_check_failed');
    expect(repo.state('v1')).toBe('live');
    expect(repo.snapshot()).toBe(before);
    expect(repo.applied).toEqual([]);
  });

  it('SPEC-4/AC-111 v1 live: rerun live check for v1 is refused and v1 stays live', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    const machine = new ReleaseStateMachine(repo);

    const error = await rejection(machine.apply('v1', { event: 'rerun_live_check', live_check_ok: true }));

    expect(error.code).toBe('transition_forbidden');
    expect(repo.state('v1')).toBe('live');
    expect(repo.applied).toEqual([]);
  });

  it('SPEC-4/X-02 staging failure: built with staging_ok false becomes failed', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v2', 'built');
    const machine = new ReleaseStateMachine(repo);

    const result = await machine.apply('v2', { event: 'run_staging', staging_ok: false });

    expect(result).toMatchObject({ from: 'built', to: 'failed' });
    expect(repo.state('v2')).toBe('failed');
  });

  it('SPEC-4/AC-04 newer release passing live check (X-07): the live release becomes replaced', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'live');
    const machine = new ReleaseStateMachine(repo);

    const result = await machine.apply('v1', { event: 'newer_release_live' });

    expect(result).toMatchObject({ from: 'live', to: 'replaced' });
    expect(repo.state('v1')).toBe('replaced');
  });
});

// Lưới SPEC-4 mục 4, các cột sự kiện tiến. 'forbidden' = từ chối; 'unchanged' = "không đổi"; còn lại là trạng thái mới.
type Cell = 'forbidden' | 'unchanged' | ReleaseState;
const VALID_EVENT = {
  run_staging: { event: 'run_staging', staging_ok: true },
  deploy_production: { event: 'deploy_production', deploy_ok: true, live_check_ok: true },
  rerun_live_check: { event: 'rerun_live_check', live_check_ok: true },
  newer_release_live: { event: 'newer_release_live' },
} as const;

const GRID: Record<ReleaseState, Record<keyof typeof VALID_EVENT, Cell>> = {
  built: {
    run_staging: 'passed_staging',
    deploy_production: 'forbidden',
    rerun_live_check: 'forbidden',
    newer_release_live: 'forbidden',
  },
  passed_staging: {
    run_staging: 'forbidden',
    deploy_production: 'live',
    rerun_live_check: 'forbidden',
    newer_release_live: 'forbidden',
  },
  live: {
    run_staging: 'forbidden',
    deploy_production: 'forbidden',
    rerun_live_check: 'forbidden',
    newer_release_live: 'replaced',
  },
  live_check_failed: {
    run_staging: 'forbidden',
    deploy_production: 'forbidden',
    rerun_live_check: 'live',
    newer_release_live: 'forbidden',
  },
  failed: {
    run_staging: 'forbidden',
    deploy_production: 'forbidden',
    rerun_live_check: 'forbidden',
    newer_release_live: 'unchanged',
  },
  rolled_back: {
    run_staging: 'forbidden',
    deploy_production: 'forbidden',
    rerun_live_check: 'forbidden',
    newer_release_live: 'unchanged',
  },
  replaced: {
    run_staging: 'forbidden',
    deploy_production: 'forbidden',
    rerun_live_check: 'forbidden',
    newer_release_live: 'unchanged',
  },
};

describe('release state machine, forward grid (SPEC-4 mục 4, DSN-1/DM-45)', () => {
  it('DM-45: the seven states are exactly the enum values of release.state', () => {
    expect([...RELEASE_STATES]).toEqual([
      'built',
      'passed_staging',
      'live',
      'live_check_failed',
      'failed',
      'rolled_back',
      'replaced',
    ]);
    expect([...FORWARD_EVENTS].sort()).toEqual(Object.keys(VALID_EVENT).sort());
  });

  const cases = RELEASE_STATES.flatMap((state) =>
    FORWARD_EVENTS.map((event) => ({ state, event, expected: GRID[state][event] })),
  );
  expect(cases).toHaveLength(28);

  it.each(cases)('SPEC-4/R-02 grid cell $state x $event -> $expected (machine)', async ({ state, event, expected }) => {
    const repo = new MemoryReleaseRepository();
    repo.add('r', state);
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    const outcome = machine.apply('r', VALID_EVENT[event]);

    if (expected === 'forbidden') {
      const error = await rejection(outcome);
      expect(error.code).toBe('transition_forbidden');
      expect(repo.snapshot()).toBe(before);
      expect(repo.applied).toEqual([]);
    } else if (expected === 'unchanged') {
      await expect(outcome).resolves.toMatchObject({ from: state, to: state });
      expect(repo.snapshot()).toBe(before);
      expect(repo.applied).toEqual([]);
    } else {
      await expect(outcome).resolves.toMatchObject({ from: state, to: expected });
      expect(repo.state('r')).toBe(expected);
    }
  });

  it.each(cases)('SPEC-4/R-02 grid cell $state x $event -> $expected (pure decision)', ({ state, event, expected }) => {
    const decision = decideForward(state, VALID_EVENT[event]);
    if (expected === 'forbidden') {
      expect(decision).toEqual({ ok: false, code: 'transition_forbidden' });
    } else if (expected === 'unchanged') {
      expect(decision).toMatchObject({ ok: true, to: state });
    } else {
      expect(decision).toMatchObject({ ok: true, to: expected });
    }
  });

  it('SPEC-4/R-02 the guard picks the target: staging_ok, deploy_ok and live_check_ok decide X-01/X-02, X-03/X-04/X-09, X-12/X-13', () => {
    expect(decideForward('built', { event: 'run_staging', staging_ok: true })).toMatchObject({ to: 'passed_staging' });
    expect(decideForward('built', { event: 'run_staging', staging_ok: false })).toMatchObject({ to: 'failed' });
    expect(
      decideForward('passed_staging', { event: 'deploy_production', deploy_ok: true, live_check_ok: true }),
    ).toMatchObject({ to: 'live' });
    expect(
      decideForward('passed_staging', { event: 'deploy_production', deploy_ok: true, live_check_ok: false }),
    ).toMatchObject({ to: 'live_check_failed' });
    expect(decideForward('passed_staging', { event: 'deploy_production', deploy_ok: false })).toMatchObject({
      to: 'failed',
    });
    expect(
      decideForward('passed_staging', { event: 'deploy_production', deploy_ok: false, live_check_ok: true }),
    ).toMatchObject({ to: 'failed' });
    expect(decideForward('live_check_failed', { event: 'rerun_live_check', live_check_ok: true })).toMatchObject({
      to: 'live',
    });
    expect(decideForward('live_check_failed', { event: 'rerun_live_check', live_check_ok: false })).toMatchObject({
      to: 'live_check_failed',
    });
  });

  it('SPEC-4/R-02 fail-closed: the pure decision refuses a guard that is truthy but not boolean true, instead of reading it as true or false', () => {
    const decide = (event: unknown) => decideForward('passed_staging', event as never);
    expect(decide({ event: 'deploy_production', deploy_ok: 1, live_check_ok: true })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(decide({ event: 'deploy_production', deploy_ok: true, live_check_ok: 'true' })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(decideForward('built', { event: 'run_staging', staging_ok: 'true' } as never)).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(decideForward('live_check_failed', { event: 'rerun_live_check', live_check_ok: 1 } as never)).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(decide({ event: 'nope' })).toEqual({ ok: false, code: 'unknown_event' });
    expect(decide(null)).toEqual({ ok: false, code: 'invalid_input' });
  });

  it('SPEC-4/R-02 rollback is not a forward event: the forward parser refuses it as unknown_event', () => {
    expect(() => parseForwardEvent({ event: 'rollback' })).toThrow(expect.objectContaining({ code: 'unknown_event' }));
  });

  it.each([
    ['an unknown event name', { event: 'rollback_all' }, 'unknown_event'],
    ['a missing event', {}, 'unknown_event'],
    ['an event that is not a string', { event: 1 }, 'unknown_event'],
    ['an event named like an object property', { event: 'constructor' }, 'unknown_event'],
    ['an input that is null', null, 'invalid_input'],
    ['an input that is a string', 'run_staging', 'invalid_input'],
    ['an input that is an array', [], 'invalid_input'],
    ['a missing staging_ok', { event: 'run_staging' }, 'invalid_input'],
    ['staging_ok as the string "true"', { event: 'run_staging', staging_ok: 'true' }, 'invalid_input'],
    ['staging_ok as 1', { event: 'run_staging', staging_ok: 1 }, 'invalid_input'],
    ['a missing deploy_ok', { event: 'deploy_production', live_check_ok: true }, 'invalid_input'],
    ['deploy_ok as 1', { event: 'deploy_production', deploy_ok: 1, live_check_ok: true }, 'invalid_input'],
    ['deploy_ok true and live_check_ok missing', { event: 'deploy_production', deploy_ok: true }, 'invalid_input'],
    [
      'deploy_ok true and live_check_ok as a string',
      { event: 'deploy_production', deploy_ok: true, live_check_ok: 'yes' },
      'invalid_input',
    ],
    ['a missing live_check_ok on a rerun', { event: 'rerun_live_check' }, 'invalid_input'],
    ['live_check_ok as null on a rerun', { event: 'rerun_live_check', live_check_ok: null }, 'invalid_input'],
    ['an extra field', { event: 'run_staging', staging_ok: true, force: true }, 'invalid_input'],
    ['a guard on an event that takes none', { event: 'newer_release_live', live_check_ok: true }, 'invalid_input'],
  ])('SPEC-4/R-02 fail-closed: %s is refused', async (_label, input, code) => {
    const repo = new MemoryReleaseRepository();
    repo.add('r', 'built');
    repo.add('p', 'passed_staging');
    repo.add('l', 'live');
    repo.add('f', 'live_check_failed');
    const before = repo.snapshot();
    const machine = new ReleaseStateMachine(repo);

    for (const id of ['r', 'p', 'l', 'f']) {
      const error = await rejection(machine.apply(id, input));
      expect(error.code).toBe(code);
    }
    expect(repo.snapshot()).toBe(before);
    expect(repo.applied).toEqual([]);
  });

  it('SPEC-4/R-02 fail-closed: a state that is not one of the seven values is refused for every forward event', async () => {
    for (const state of ['', 'LIVE', 'outdated', 'live, kiểm lỗi', 'toString', undefined, null, 7]) {
      const repo = new MemoryReleaseRepository();
      repo.add('r', state as unknown as string);
      const machine = new ReleaseStateMachine(repo);
      const before = repo.snapshot();
      for (const event of Object.values(VALID_EVENT)) {
        const error = await rejection(machine.apply('r', event));
        expect(error.code).toBe('unknown_state');
      }
      expect(repo.snapshot()).toBe(before);
    }
    expect(decideForward('outdated' as ReleaseState, VALID_EVENT.run_staging)).toEqual({
      ok: false,
      code: 'unknown_state',
    });
  });

  it('SPEC-4/R-02 fail-closed: a release id that is not a non-empty string, or not found, is refused', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('r', 'built');
    const machine = new ReleaseStateMachine(repo);

    expect((await rejection(machine.apply('missing', VALID_EVENT.run_staging))).code).toBe('release_not_found');
    for (const id of ['', undefined, null, 5, {}]) {
      expect((await rejection(machine.apply(id as unknown as string, VALID_EVENT.run_staging))).code).toBe(
        'invalid_input',
      );
    }
    expect(repo.state('r')).toBe('built');
  });

  it('SPEC-4/R-02 the previous release of a promoted release must exist: a dangling reference refuses the rerun and changes nothing', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v2', 'live_check_failed', 'ghost');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v2', { event: 'rerun_live_check', live_check_ok: true }));

    expect(error.code).toBe('previous_release_invalid');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/R-02 the previous release in a state that cannot be replaced (built) refuses the transition and changes nothing', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'built');
    repo.add('v2', 'live_check_failed', 'v1');
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    const error = await rejection(machine.apply('v2', { event: 'rerun_live_check', live_check_ok: true }));

    expect(error.code).toBe('previous_release_invalid');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/R-02 a concurrent change (compare-and-set refused by the repository) is refused with a stable code', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'passed_staging');
    repo.staleOnApply = true;
    const machine = new ReleaseStateMachine(repo);

    const error = await rejection(
      machine.apply('v1', { event: 'deploy_production', deploy_ok: true, live_check_ok: true }),
    );

    expect(error.code).toBe('concurrent_change');
    expect(repo.state('v1')).toBe('passed_staging');
  });

  it('SPEC-4/R-02 a repository that answers with a truthy non-true value is treated as refused (strict === true)', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('v1', 'built');
    repo.apply = async () => 1 as unknown as boolean;
    const machine = new ReleaseStateMachine(repo);

    const error = await rejection(machine.apply('v1', VALID_EVENT.run_staging));

    expect(error.code).toBe('concurrent_change');
  });

  // Mỗi ca chỉ cho đúng một phương thức của kho ném; mọi chỗ gọi kho đều phải đi qua cùng một lớp bọc.
  it.each([
    {
      method: 'find',
      nth: 1,
      id: 'v1',
      setup: (repo: MemoryReleaseRepository) => repo.add('v1', 'built'),
      event: VALID_EVENT.run_staging,
    },
    {
      method: 'findLive',
      nth: 1,
      id: 'v2',
      setup: (repo: MemoryReleaseRepository) => {
        repo.add('v1', 'live');
        repo.add('v2', 'passed_staging');
      },
      event: VALID_EVENT.deploy_production,
    },
    {
      method: 'find (the previous release, second call)',
      nth: 2,
      id: 'v2',
      setup: (repo: MemoryReleaseRepository) => {
        repo.add('v1', 'live');
        repo.add('v2', 'live_check_failed', 'v1');
      },
      event: VALID_EVENT.rerun_live_check,
    },
    {
      method: 'apply',
      nth: 1,
      id: 'v1',
      setup: (repo: MemoryReleaseRepository) => repo.add('v1', 'built'),
      event: VALID_EVENT.run_staging,
    },
  ])('SPEC-4/R-02 a failure of repository.$method is refused with repository_failed and leaks no internal detail', async (c) => {
    const repo = new MemoryReleaseRepository();
    c.setup(repo);
    const name = c.method.startsWith('find (') ? 'find' : (c.method as 'find' | 'findLive' | 'apply');
    repo.failOn = {
      method: name,
      nth: c.nth,
      error: new Error('connect ECONNREFUSED postgres://user:hunter2@db.internal:5432/app'),
    };
    const machine = new ReleaseStateMachine(repo);
    const before = repo.snapshot();

    const error = await rejection(machine.apply(c.id, c.event));

    expect(error.code).toBe('repository_failed');
    const surface = `${error.message} ${error.stack ?? ''} ${JSON.stringify(error)} ${String(error.cause ?? '')}`;
    expect(surface).not.toContain('hunter2');
    expect(surface).not.toContain('db.internal');
    expect(repo.snapshot()).toBe(before);
  });

  it('SPEC-4/R-02 refusal messages are fixed sentences that never echo the input (release id, event name, state)', async () => {
    const repo = new MemoryReleaseRepository();
    repo.add('secret-release-id', 'live');
    const machine = new ReleaseStateMachine(repo);

    const forbidden = await rejection(machine.apply('secret-release-id', VALID_EVENT.run_staging));
    const unknownEvent = await rejection(machine.apply('secret-release-id', { event: 'hunter2-event' }));
    const missing = await rejection(machine.apply('hunter2-id', VALID_EVENT.run_staging));

    for (const error of [forbidden, unknownEvent, missing]) {
      expect(error.message).not.toMatch(/secret-release-id|hunter2|live|run_staging/);
      expect(error.name).toBe('ReleaseTransitionError');
    }
  });
});
