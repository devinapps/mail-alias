import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import type { Logger } from 'pino';
import { Public } from '../auth/public.decorator';
import { generateReferenceId } from '../common/errors/reference-id';
import { PG_POOL } from '../db/db.module';

export const RELEASE_VERSION = Symbol('RELEASE_VERSION');
export const HEALTH_DB_TIMEOUT_MS = Symbol('HEALTH_DB_TIMEOUT_MS');
export const HEALTH_LOGGER = Symbol('HEALTH_LOGGER');

// Giá trị mặc định BẢO THỦ do kỹ sư chọn, không lấy từ spec nào: monitor gọi mỗi phút nên DB không đáp trong 2 giây là "không kết nối được".
export const DEFAULT_DB_TIMEOUT_MS = 2_000;

class DbTimeout extends Error {}

interface StatusResponse {
  status(code: number): unknown;
}

// DSN-1/API-90: thân chỉ có {status, version}; 503 chỉ có {status:"unavailable"}.
// SPEC-1/R-06: endpoint nằm trong danh sách công khai (auth/public-routes.reviewed.ts) nên không cần phiên.
@Controller('api/health')
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pick<Pool, 'connect'>,
    @Inject(RELEASE_VERSION) private readonly version: string | undefined,
    @Inject(HEALTH_DB_TIMEOUT_MS) private readonly dbTimeoutMs: number,
    @Inject(HEALTH_LOGGER) private readonly logger: Logger,
  ) {}

  @Public()
  @Get('live')
  async live(@Res({ passthrough: true }) response: StatusResponse): Promise<{ status: 'ok'; version: string } | { status: 'unavailable' }> {
    // Không có version thì không có gì đúng để báo (bản live phải báo đúng artifact, SPEC-4/DF-01): từ chối, không trả chuỗi rỗng.
    // trim chỉ để phát hiện giá trị rỗng; giá trị hợp lệ được trả nguyên văn.
    if (!this.version?.trim()) return this.unavailable(response, 'health check failed: RELEASE_VERSION missing');
    try {
      await this.checkDatabase();
    } catch (error) {
      return this.unavailable(
        response,
        error instanceof DbTimeout ? 'health check failed: database timeout' : 'health check failed: database error',
        error instanceof DbTimeout ? undefined : error,
      );
    }
    return { status: 'ok', version: this.version };
  }

  // msg tĩnh riêng cho từng nguyên nhân để vận hành phân biệt mà không cần đọc thông điệp lỗi (có thể mang chuỗi kết nối).
  // Reference ID chỉ ghi log phía server (DSN-1/API-90, SPEC-4/DF-08), không trả ra ngoài.
  private unavailable(response: StatusResponse, msg: string, err?: unknown): { status: 'unavailable' } {
    response.status(503);
    try {
      this.logger.error(
        { route: 'GET /api/health/live', result: 'error', referenceId: generateReferenceId(), status: 503, err },
        msg,
      );
    } catch {
      // log hỏng không được làm mất phản hồi
    }
    return { status: 'unavailable' };
  }

  // Quá hạn thì HỦY kết nối (release(true)) thay vì để câu truy vấn treo giữ nó: mạng blackhole mà monitor gọi mỗi phút
  // sẽ làm cạn pool (max 10) của cả ứng dụng. release(true) làm pg đóng socket nên câu truy vấn đang treo bị hủy.
  private async checkDatabase(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    let client: PoolClient | undefined;
    const release = (destroy?: boolean): void => {
      const held = client;
      client = undefined;
      held?.release(destroy);
    };
    const work = (async () => {
      const connected = await this.pool.connect();
      client = connected;
      if (timedOut) return release(true); // connect() trả muộn sau khi đã quá hạn
      try {
        await connected.query('SELECT 1');
      } catch (error) {
        release(true); // lỗi truy vấn có thể là kết nối hỏng: không trả lại pool
        throw error;
      }
      release();
    })();
    try {
      await Promise.race([
        work,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            release(true);
            reject(new DbTimeout());
          }, this.dbTimeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
