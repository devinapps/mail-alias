// Lệnh worker `scope-check` (DSN-1/API-93) và job cron cùng tên (DSN-1/CMP-13, DSN-1/RZ-82).
//   node dist/worker.js scope-check <env> [hub]
// Như `live-check`, môi trường là CONFIG_FILE của máy chạy lệnh; `env` chỉ được kiểm dạng. In một dòng mỗi (hub, scope), exit 1 khi có lỗi.
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '../../common/config/config.module';
import { DbModule } from '../../db/db.module';
import { GoogleModule } from '../../google/google.module';
import { ScopeCheckService } from '../../google/scope-check.service';
import type { JobContext, JobDefinition } from '../job-registry';
// Chỉ import kiểu từ index (index import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { WorkerCommand, WorkerCommandIo } from './index';

const ENV_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const USAGE = 'Usage: scope-check <env> [hub]';

// SPEC-4/AC-18, DSN-1/RZ-82: mỗi 15 phút, cùng chu kỳ giám sát của health check, để lỗi scope được cảnh báo trong một chu kỳ. Không chạy bù: lượt kế tiếp
// cách tối đa 15 phút.
@Injectable()
export class ScopeCheckJob implements JobDefinition {
  readonly name = 'scope-check';
  readonly schedule = '*/15 * * * *';
  readonly catchUp = false;

  constructor(private readonly service: ScopeCheckService) {}

  async run({ logger }: JobContext): Promise<void> {
    if (!this.service.available) throw new Error('Google chưa được nối, không chạy được scope-check');
    const results = await this.service.run();
    this.service.report(results);
    logger.info({ failed: results.filter((result) => !result.ok).length, total: results.length }, 'Đã kiểm scope Google');
  }
}

@Module({
  imports: [ConfigModule, DbModule, { ...GoogleModule.registerFromConfig(), global: true }],
  providers: [ScopeCheckService],
})
class ScopeCheckCommandModule {}

export function createScopeCheckCommand(open: () => Promise<{ service: Pick<ScopeCheckService, 'run'>; close(): Promise<void> }>): WorkerCommand {
  return {
    name: 'scope-check',
    usage: USAGE,
    async run(args: string[], io: WorkerCommandIo): Promise<number> {
      const [env, hub, ...rest] = args;
      if (env === undefined || !ENV_NAME.test(env) || rest.length > 0) {
        io.err(USAGE);
        return 2;
      }
      const handle = await open();
      try {
        const results = await handle.service.run(hub === undefined ? {} : { hub });
        // Hub là địa chỉ hộp thư hub của môi trường (không phải hộp thư nhân viên); không token, không message của Google.
        for (const result of results) io.out(`${result.hub} ${result.scopeName} ${result.scope}: ${result.ok ? 'đạt' : `lỗi (${result.cause})`}`);
        if (results.length === 0) io.out('scope-check: không có hub enabled nào để kiểm');
        return results.every((result) => result.ok) ? 0 : 1;
      } finally {
        await handle.close();
      }
    },
  };
}

export function createDefaultScopeCheckCommand(): WorkerCommand {
  return createScopeCheckCommand(async () => {
    const context = await NestFactory.createApplicationContext(ScopeCheckCommandModule, { logger: false, abortOnError: false });
    return { service: context.get(ScopeCheckService), close: () => context.close() };
  });
}
