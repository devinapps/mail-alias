import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';
import { isMfaSession, type SessionIdentity } from './mfa-session';

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

const ENV_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const VALUES: Record<string, string> = { on: 'true', off: 'false' };
const USAGE = 'invite-proof-switch <env> <on|off>';

// Phần SSM mà lệnh dùng; bản thật ghi bằng danh tính của phiên Operator, nên LastModifiedUser là Operator.
export interface SwitchParameterStore {
  get(name: string): Promise<string | undefined>;
  put(name: string, value: string): Promise<void>;
}

export interface InviteProofSwitchDeps {
  session(): Promise<SessionIdentity>;
  ssm: SwitchParameterStore;
}

// DSN-1/DM-37: tham số String ngoài tệp cấu hình phát hành.
export function inviteProofParameterName(env: string): string {
  return `/${env}/settings/invite_proof_enabled`;
}

// DSN-1/API-96, DSN-1/RZ-99: chạy trên máy Operator, không qua pipeline; không đọc hay lấy `release_lock`, không chạm DB,
// không nhận actor làm tham số (actor là LastModifiedUser do SSM ghi theo danh tính của phiên).
export function createInviteProofSwitchCommand(deps: InviteProofSwitchDeps): OpsCommand {
  return {
    name: 'invite-proof-switch',
    usage: USAGE,
    async run(args: string[], io: CliIo): Promise<number> {
      const [env, choice] = args;
      const value = choice === undefined ? undefined : VALUES[choice];
      if (args.length !== 2 || !env || !ENV_NAME.test(env) || !value) {
        io.err(`Usage: ops-cli ${USAGE}`);
        return EXIT_USAGE;
      }
      const name = inviteProofParameterName(env);
      try {
        // DSN-1/DEC-16: từ chối khi phiên AWS không có MFA.
        if (!isMfaSession(await deps.session())) {
          io.err('invite-proof-switch: phiên AWS không có MFA (cần phiên IAM Identity Center), không ghi');
          return EXIT_FAILURE;
        }
        // DSN-1/API-96: giá trị bằng giá trị hiện tại thì dừng, không ghi SSM.
        if ((await deps.ssm.get(name)) === value) {
          io.out(`invite-proof-switch: ${name} đã là ${value}, không ghi`);
          return EXIT_OK;
        }
        await deps.ssm.put(name, value);
      } catch {
        io.err('invite-proof-switch: gọi AWS lỗi, kiểm tra phiên AWS');
        return EXIT_FAILURE;
      }
      io.out(`invite-proof-switch: đã ghi ${name} = ${value}`);
      return EXIT_OK;
    },
  };
}

// Bản thật qua AWS CLI trên máy Operator (repo chưa có @aws-sdk/client-ssm), dùng chính phiên Identity Center của Operator.
export function awsCliParameterStore(): SwitchParameterStore {
  const aws = (args: string[]) => promisify(execFile)('aws', ['ssm', ...args, '--output', 'json']);
  return {
    async get(name) {
      try {
        const { stdout } = await aws(['get-parameter', '--name', name]);
        return (JSON.parse(stdout) as { Parameter?: { Value?: string } }).Parameter?.Value;
      } catch (error) {
        if (String((error as { stderr?: unknown }).stderr ?? '').includes('ParameterNotFound')) return undefined;
        throw error;
      }
    },
    async put(name, value) {
      await aws(['put-parameter', '--name', name, '--type', 'String', '--value', value, '--overwrite']);
    },
  };
}
