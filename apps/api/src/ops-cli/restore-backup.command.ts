import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';
import { isMfaSession, type SessionIdentity } from './mfa-session';

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

const DAY_MS = 24 * 60 * 60 * 1000;
// DSN-1/RZ-83: retention 35 ngày của RDS (không ngắn hơn 30 ngày của SPEC-4/N-02).
const RETENTION_MS = 35 * DAY_MS;
// SPEC-4/R-07: mất không quá 24 giờ thay đổi.
const MAX_LOSS_MS = DAY_MS;

const ENV_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const USAGE = 'restore-backup <env> [<thời điểm ISO-8601>] --confirm';

// Phần RDS mà lệnh dùng; bản thật chạy bằng phiên Identity Center của Operator.
export interface RestoreRds {
  latestRestorableTime(env: string): Promise<Date>;
  // Khôi phục theo thời điểm ra instance mới, trả định danh instance mới.
  restoreToPointInTime(env: string, point: Date): Promise<string>;
  waitAvailable(instance: string): Promise<void>;
}

export interface RestoreBackupDeps {
  session(): Promise<SessionIdentity>;
  rds: RestoreRds;
  now(): Date;
  // Gọi RestoreService.apply với instance mới làm nguồn (PLAN-5/TK-14).
  apply(instance: string, input: { actor: string; restorePoint: string }): Promise<void>;
}

// DSN-1/API-95: input env, thời điểm khôi phục, xác nhận; không có tham số actor (actor là danh tính phiên Operator).
export function createRestoreBackupCommand(deps: RestoreBackupDeps): OpsCommand {
  return {
    name: 'restore-backup',
    usage: USAGE,
    async run(args: string[], io: CliIo): Promise<number> {
      const confirmed = args.includes('--confirm');
      const [env, at, ...rest] = args.filter((arg) => arg !== '--confirm');
      const requested = at === undefined ? undefined : new Date(at);
      if (!confirmed || !env || !ENV_NAME.test(env) || rest.length > 0 || (requested && Number.isNaN(requested.getTime()))) {
        io.err(`Usage: ops-cli ${USAGE}`);
        return EXIT_USAGE;
      }
      try {
        // DSN-1/DEC-16: lệnh vận hành chỉ chạy bằng phiên có MFA.
        const identity = await deps.session();
        if (!isMfaSession(identity)) {
          io.err('restore-backup: phiên AWS không có MFA (cần phiên IAM Identity Center), không khôi phục');
          return EXIT_FAILURE;
        }
        const now = deps.now().getTime();
        const latest = await deps.rds.latestRestorableTime(env);
        // SPEC-4/R-07: mặc định là điểm khôi phục mới nhất; cũ hơn 24 giờ thì từ chối.
        const point = requested ?? latest;
        if (!requested && now - latest.getTime() > MAX_LOSS_MS) {
          io.err('restore-backup: điểm khôi phục mới nhất cũ hơn 24 giờ, không khôi phục');
          return EXIT_FAILURE;
        }
        // DSN-1/API-95: từ chối khi thời điểm ngoài cửa sổ giữ.
        if (point.getTime() < now - RETENTION_MS || point.getTime() > latest.getTime()) {
          io.err('restore-backup: thời điểm ngoài cửa sổ giữ, không khôi phục');
          return EXIT_FAILURE;
        }
        // DSN-1/RZ-83: khôi phục ra instance mới, chờ sẵn sàng rồi áp lên DB đang chạy trong một giao dịch.
        const instance = await deps.rds.restoreToPointInTime(env, point);
        await deps.rds.waitAvailable(instance);
        const restorePoint = point.toISOString();
        await deps.apply(instance, { actor: identity.arn, restorePoint });
        io.out(`restore-backup: đã khôi phục ${env} về ${restorePoint} từ ${instance}`);
        return EXIT_OK;
      } catch {
        io.err('restore-backup: khôi phục lỗi, DB đang chạy không đổi');
        return EXIT_FAILURE;
      }
    },
  };
}

// Bản thật qua AWS CLI trên máy Operator. `sourceInstance(env)` là định danh instance RDS đang chạy của môi trường.
export function awsCliRestoreRds(sourceInstance: (env: string) => string, now: () => Date = () => new Date()): RestoreRds {
  const aws = (args: string[]) => promisify(execFile)('aws', ['rds', ...args, '--output', 'json']);
  return {
    async latestRestorableTime(env) {
      const { stdout } = await aws(['describe-db-instances', '--db-instance-identifier', sourceInstance(env)]);
      const value = (JSON.parse(stdout) as { DBInstances?: { LatestRestorableTime?: string }[] }).DBInstances?.[0]?.LatestRestorableTime;
      if (!value) throw new Error('LatestRestorableTime missing');
      return new Date(value);
    },
    async restoreToPointInTime(env, point) {
      const target = `${sourceInstance(env)}-restore-${now().getTime()}`;
      await aws([
        'restore-db-instance-to-point-in-time',
        '--source-db-instance-identifier',
        sourceInstance(env),
        '--target-db-instance-identifier',
        target,
        '--restore-time',
        point.toISOString(),
      ]);
      return target;
    },
    async waitAvailable(instance) {
      await promisify(execFile)('aws', ['rds', 'wait', 'db-instance-available', '--db-instance-identifier', instance]);
    },
  };
}

// Endpoint của instance mới để mở pool nguồn.
export async function awsCliInstanceEndpoint(instance: string): Promise<string> {
  const { stdout } = await promisify(execFile)('aws', ['rds', 'describe-db-instances', '--db-instance-identifier', instance, '--output', 'json']);
  const address = (JSON.parse(stdout) as { DBInstances?: { Endpoint?: { Address?: string } }[] }).DBInstances?.[0]?.Endpoint?.Address;
  if (!address) throw new Error('Endpoint missing');
  return address;
}
