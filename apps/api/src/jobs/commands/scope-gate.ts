// Cổng kiểm scope Gmail thật của `live-check` (DSN-1/API-92, DSN-1/RZ-82): chạy kiểm scope (DSN-1/API-93, PLAN-5/TK-08) với token mới ở mọi hub
// enabled, báo sự cố cho mọi lỗi (thư cảnh báo nêu tên scope và hub), rồi chỉ để lỗi Gmail ở hub không mang dấu "không truy cập được" chặn kiểm live.
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Pool } from 'pg';
import { ConfigModule } from '../../common/config/config.module';
import { DbModule, PG_POOL } from '../../db/db.module';
import { GoogleModule } from '../../google/google.module';
import { ScopeCheckService } from '../../google/scope-check.service';
import type { ScopeGate, ScopeResult } from './live-check';

export interface GmailScopeGateDeps {
  service: Pick<ScopeCheckService, 'run' | 'report'>;
  pool: Pick<Pool, 'query'>;
}

export function createGmailScopeGate({ service, pool }: GmailScopeGateDeps): ScopeGate {
  return async () => {
    // SPEC-4/AC-124: ScopeCheckService luôn xin token mới (bỏ cache), nên chạy lại kiểm live dùng ngay ủy quyền mới.
    const results = await service.run();
    // SPEC-4/R-11, SPEC-4/AC-92, SPEC-4/AC-123, SPEC-4/AC-138: mọi lỗi (kể cả hub mang dấu, Calendar, Drive) mở sự cố và gửi cảnh báo.
    service.report(results);
    const { rows } = await pool.query<{ id: string }>("SELECT id FROM hub WHERE state = 'enabled' AND unreachable_since IS NOT NULL");
    const marked = new Set(rows.map((row) => row.id));
    return results.map(
      (result): ScopeResult => ({
        // Định danh in ra không mang địa chỉ hộp thư: id hub (uuid) và tên dịch vụ.
        hub: result.hubId,
        scope: result.scopeName,
        ok: result.ok,
        // SPEC-4/R-06, DSN-1/RZ-82: chỉ lỗi Gmail ở hub enabled không mang dấu mới làm kiểm live lỗi.
        blocking: result.scopeName === 'Gmail' && !marked.has(result.hubId),
        ...(result.ok ? {} : { reason: 'scope_failed' }),
      }),
    );
  };
}

@Module({
  imports: [ConfigModule, DbModule, { ...GoogleModule.registerFromConfig(), global: true }],
  providers: [ScopeCheckService],
})
class LiveCheckScopeModule {}

// Cổng thật cho lệnh: dựng ngữ cảnh Nest mỗi lần gọi (ConfigModule đọc CONFIG_FILE, DbModule đọc DATABASE_URL của tiến trình) rồi đóng.
export function createDefaultGmailScopeGate(): ScopeGate {
  return async (context) => {
    const app = await NestFactory.createApplicationContext(LiveCheckScopeModule, { logger: false, abortOnError: false });
    try {
      return await createGmailScopeGate({ service: app.get(ScopeCheckService), pool: app.get(PG_POOL) })(context);
    } finally {
      await app.close();
    }
  };
}
