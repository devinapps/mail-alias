import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { Pool } from 'pg';
import { createPoolFromEnv } from './pool';

export const PG_POOL = Symbol('PG_POOL');

// Một pool cho cả tiến trình (DSN-1/CMP-15), chuỗi kết nối lấy từ DATABASE_URL, đóng khi ứng dụng tắt.
@Global()
@Module({
  providers: [{ provide: PG_POOL, useFactory: () => createPoolFromEnv(process.env) }],
  exports: [PG_POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
