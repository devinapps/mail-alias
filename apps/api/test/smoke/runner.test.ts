import { describe, expect, it } from 'vitest';
import { SmokeRunner, type SmokeStep } from '../../smoke/runner';
import { isTestMarked, withTestMark } from '../../src/common/test-mark';

class TransientGoogleError extends Error {
  readonly status = 503;
}

// Google giả: kho đối tượng theo id, có thể cấu hình để đọc lại không thấy hoặc xoá lỗi tạm.
function fakeGoogle(opts: { dropWrites?: boolean; deleteFailsTransient?: boolean } = {}) {
  const objects = new Map<string, string>();
  let seq = 0;
  return {
    objects,
    create: async (name: string) => {
      const id = `o${++seq}`;
      if (!opts.dropWrites) objects.set(id, name);
      return id;
    },
    get: async (id: string) => objects.get(id),
    delete: async (id: string) => {
      if (opts.deleteFailsTransient) throw new TransientGoogleError('Google tạm thời không phản hồi');
      objects.delete(id);
    },
    markedLeft: () => [...objects.values()].filter(isTestMarked),
  };
}

type FakeGoogle = ReturnType<typeof fakeGoogle>;

function createStep(google: FakeGoogle, n: number): SmokeStep {
  return {
    name: `bước ${n}`,
    run: async (ledger) => {
      const id = await google.create(withTestMark(`đối tượng ${n}`));
      ledger.record(`đối tượng ${n}`, () => google.delete(id));
      return { verify: async () => (await google.get(id)) !== undefined };
    },
  };
}

describe('SmokeRunner', () => {
  it('SPEC-4/AC-60: lỗi ở bước 3 trên 6 thì không còn đối tượng nào mang dấu test', async () => {
    const google = fakeGoogle();
    const executed: number[] = [];
    const steps = [1, 2, 3, 4, 5, 6].map((n) => {
      const step = createStep(google, n);
      return {
        name: step.name,
        run: async (ledger: Parameters<SmokeStep['run']>[0]) => {
          executed.push(n);
          const result = await step.run(ledger);
          if (n === 3) throw new Error('bước 3 lỗi');
          return result;
        },
      };
    });

    const result = await new SmokeRunner(steps).run();

    expect(result.ok).toBe(false);
    expect(executed).toEqual([1, 2, 3]);
    expect(google.markedLeft()).toEqual([]);
  });

  it('SPEC-4/AC-61: bước báo thành công nhưng đọc lại từ Google không thấy thì cả lượt lỗi', async () => {
    const google = fakeGoogle({ dropWrites: true });
    const result = await new SmokeRunner([createStep(google, 1)]).run();

    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.step === 'bước 1' && f.phase === 'verify')).toBe(true);
  });

  it('SPEC-4/AC-88: bước dọn nhận lỗi tạm của Google thì cả lượt lỗi', async () => {
    const google = fakeGoogle({ deleteFailsTransient: true });
    const result = await new SmokeRunner([createStep(google, 1), createStep(google, 2)]).run();

    expect(result.ok).toBe(false);
    expect(result.failures.filter((f) => f.phase === 'cleanup')).toHaveLength(2);
  });
});
