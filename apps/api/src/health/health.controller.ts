import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { generateReferenceId } from '../common/errors/reference-id';
import { PG_POOL } from '../db/db.module';

export const RELEASE_VERSION = Symbol('RELEASE_VERSION');
export const HEALTH_DB_TIMEOUT_MS = Symbol('HEALTH_DB_TIMEOUT_MS');
export const HEALTH_LOGGER = Symbol('HEALTH_LOGGER');

// Giá trị mặc định BẢO THỦ do kỹ sư chọn, không lấy từ spec nào: monitor gọi mỗi phút nên DB không đáp trong 2 giây là "không kết nối được".
export const DEFAULT_DB_TIMEOUT_MS = 2_000;

interface StatusResponse {
  status(code: number): unknown;
}

// DSN-1/API-90: thân chỉ có {status, version}; 503 chỉ có {status:"unavailable"}.
// SPEC-1/R-06: endpoint nằm trong danh sách công khai nên không cần phiên (đánh dấu @Public() thuộc PLAN-2, khi SessionGuard có).
@Controller('api/health')
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pick<Pool, 'query'>,
    @Inject(RELEASE_VERSION) private readonly version: string | undefined,
    @Inject(HEALTH_DB_TIMEOUT_MS) private readonly dbTimeoutMs: number,
    @Inject(HEALTH_LOGGER) private readonly logger: Logger,
  ) {}

  @Get('live')
  async live(@Res({ passthrough: true }) response: StatusResponse): Promise<{ status: 'ok'; version: string } | { status: 'unavailable' }> {
    try {
      // Không có version thì không có gì đúng để báo (bản live phải báo đúng artifact, SPEC-4/DF-01): từ chối, không trả chuỗi rỗng.
      const version = this.version?.trim();
      if (!version) throw new Error('thiếu RELEASE_VERSION');
      await this.checkDatabase();
      return { status: 'ok', version };
    } catch (error) {
      response.status(503);
      // Reference ID chỉ ghi log phía server (DSN-1/API-90, SPEC-4/DF-08), không trả ra ngoài.
      try {
        this.logger.error(
          { route: 'GET /api/health/live', result: 'error', referenceId: generateReferenceId(), status: 503, err: error },
          'health check failed',
        );
      } catch {
        // log hỏng không được làm mất phản hồi
      }
      return { status: 'unavailable' };
    }
  }

  private async checkDatabase(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const query = this.pool.query('SELECT 1');
    // Nếu hết giờ trước, lỗi muộn của câu truy vấn không được thành unhandled rejection.
    query.catch(() => undefined);
    try {
      await Promise.race([
        query,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('DB không đáp trong thời hạn')), this.dbTimeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
