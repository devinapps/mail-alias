import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Logger } from 'pino';
import { STANDARD_MESSAGE, errorCodeForStatus } from './error-codes';
import { generateReferenceId } from './reference-id';

const STARTED_AT = Symbol('startedAt');

// Phần của request và response Express mà bộ lọc dùng (gói types của express không phải dependency trực tiếp).
interface TimedRequest {
  method: string;
  originalUrl: string;
  route?: { path?: string };
  [STARTED_AT]?: number;
}
interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

// Lỗi của body-parser (JSON sai định dạng 400, vượt giới hạn 413) không phải HttpException nhưng mang `status`.
function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  const status = (exception as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status <= 599 ? status : 500;
}

// Chỉ đường dẫn, không query string: query có thể mang token.
function routeOf(request: TimedRequest): string {
  const path = request.route?.path ?? request.originalUrl.split('?')[0];
  return `${request.method} ${path}`;
}

// SPEC-4/R-17, DSN-1/RZ-93: mọi lỗi trả thân chuẩn { code, message, referenceId } và ghi một dòng log cùng reference ID.
// Không đưa message, stack hay thân lỗi của thư viện (kể cả lỗi thô của Google) vào thân phản hồi hay log.
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<TimedRequest>();
    const response = http.getResponse<JsonResponse>();
    const status = statusOf(exception);
    const code = errorCodeForStatus(status);
    const referenceId = generateReferenceId();
    const startedAt = request[STARTED_AT];

    this.logger.error(
      {
        route: routeOf(request),
        result: 'error',
        durationMs: startedAt === undefined ? 0 : Math.round(performance.now() - startedAt),
        referenceId,
        status,
        code,
        err: exception instanceof Error ? exception : undefined,
      },
      'request failed',
    );

    response.status(status).json({ code, message: `${STANDARD_MESSAGE} Mã tham chiếu: ${referenceId}`, referenceId });
  }
}

export interface HttpOptions {
  bodyLimitBytes: number;
  logger: Logger;
}

// DSN-1/RZ-93: bộ lọc lỗi toàn cục, ValidationPipe → 400, giới hạn body từ cấu hình → 413.
// Gọi trước khi app khởi tạo; app tạo với `bodyParser: false` để body parser dùng giới hạn của cấu hình.
export function configureHttp(app: NestExpressApplication, { bodyLimitBytes, logger }: HttpOptions): void {
  app.use((request: TimedRequest, _response: unknown, next: () => void) => {
    request[STARTED_AT] = performance.now();
    next();
  });
  app.useBodyParser('json', { limit: bodyLimitBytes });
  app.useBodyParser('urlencoded', { limit: bodyLimitBytes, extended: true });
  app.useGlobalFilters(new HttpExceptionFilter(logger));
  app.useGlobalPipes(new ValidationPipe());
}
