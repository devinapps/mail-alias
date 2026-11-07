import { describe, expect, it } from 'vitest';
import { runOpsCli, type CliIo } from '../../src/ops-cli/main';
import { createRestoreBackupCommand, type RestoreRds } from '../../src/ops-cli/restore-backup.command';

const SSO_ARN = 'arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_Operator_0123456789abcdef/o1@example.com';
const IAM_USER_ARN = 'arn:aws:iam::111122223333:user/o1';
const DAY_MS = 24 * 60 * 60 * 1000;

// RDS giả: điểm khôi phục mới nhất cố định, ghi lại các lần khôi phục và chờ sẵn sàng.
function fakeRds(latest: Date) {
  const calls: string[] = [];
  const rds: RestoreRds = {
    latestRestorableTime: async (env) => {
      calls.push(`latest ${env}`);
      return latest;
    },
    restoreToPointInTime: async (env, point) => {
      calls.push(`restore ${env} ${point.toISOString()}`);
      return 'restored-1';
    },
    waitAvailable: async (instance) => {
      calls.push(`wait ${instance}`);
    },
  };
  return { rds, calls };
}

function run(now: Date, rds: RestoreRds, argv: string[], arn = SSO_ARN) {
  const out: string[] = [];
  const err: string[] = [];
  const applied: { instance: string; actor: string; restorePoint: string }[] = [];
  const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
  const command = createRestoreBackupCommand({
    session: async () => ({ arn }),
    rds,
    now: () => now,
    apply: async (instance, input) => {
      applied.push({ instance, ...input });
    },
  });
  return { out, err, applied, code: runOpsCli(['restore-backup', ...argv], [command], io) };
}

describe('lệnh restore-backup (DSN-1/API-95, DSN-1/RZ-83)', () => {
  it('SPEC-4/AC-20 mất dữ liệu 15:00 ngày 10/12/2026: điểm mặc định không sớm hơn 15:00 ngày 09/12/2026', async () => {
    const now = new Date('2026-12-10T15:00:00+07:00');
    const { rds, calls } = fakeRds(new Date('2026-12-10T14:55:00+07:00'));
    const r = run(now, rds, ['production', '--confirm']);
    expect(await r.code).toBe(0);
    expect(r.applied).toHaveLength(1);
    const point = new Date(r.applied[0]!.restorePoint);
    expect(point.getTime()).toBeGreaterThanOrEqual(new Date('2026-12-09T15:00:00+07:00').getTime());
    expect(r.applied[0]!.actor).toBe(SSO_ARN);
    expect(r.applied[0]!.instance).toBe('restored-1');
    expect(calls).toEqual(['latest production', `restore production ${point.toISOString()}`, 'wait restored-1']);
  });

  it('SPEC-4/AC-20 điểm mới nhất cũ hơn 24 giờ thì từ chối, không khôi phục', async () => {
    const now = new Date('2026-12-10T15:00:00+07:00');
    const { rds, calls } = fakeRds(new Date('2026-12-09T14:59:00+07:00'));
    const r = run(now, rds, ['production', '--confirm']);
    expect(await r.code).toBe(1);
    expect(r.applied).toHaveLength(0);
    expect(calls).toEqual(['latest production']);
  });

  it('SPEC-4/AC-21 bản 30 ngày tuổi khôi phục vào staging thành công, 36 ngày bị từ chối', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const ok = fakeRds(new Date(now.getTime() - 5 * 60 * 1000));
    const thirty = new Date(now.getTime() - 30 * DAY_MS).toISOString();
    const r1 = run(now, ok.rds, ['staging', thirty, '--confirm']);
    expect(await r1.code).toBe(0);
    expect(r1.applied).toEqual([{ instance: 'restored-1', actor: SSO_ARN, restorePoint: thirty }]);

    const no = fakeRds(new Date(now.getTime() - 5 * 60 * 1000));
    const r2 = run(now, no.rds, ['staging', new Date(now.getTime() - 36 * DAY_MS).toISOString(), '--confirm']);
    expect(await r2.code).toBe(1);
    expect(r2.applied).toHaveLength(0);
    expect(no.calls.some((c) => c.startsWith('restore'))).toBe(false);
  });

  it('thiếu xác nhận hoặc phiên không MFA thì không khôi phục', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const a = fakeRds(new Date(now.getTime() - 60_000));
    const r1 = run(now, a.rds, ['staging']);
    expect(await r1.code).toBe(2);
    expect(a.calls).toEqual([]);
    const b = fakeRds(new Date(now.getTime() - 60_000));
    const r2 = run(now, b.rds, ['staging', '--confirm'], IAM_USER_ARN);
    expect(await r2.code).toBe(1);
    expect(b.calls).toEqual([]);
  });
});
