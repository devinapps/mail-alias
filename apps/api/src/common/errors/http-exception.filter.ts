import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Logger } from 'pino';
import { AppError, ErrorCode, type JsonValue, STANDARD_MESSAGE, errorCodeForStatus } from './error-codes';
import { isGoogleFailure, translateGoogleFailure } from './google-error-translator';
import { generateReferenceId } from './reference-id';
import { hubUnreachableMessage } from './hub-unreachable-message';
import { HubFaultError } from '../../google/hub-fault';
import { AlertIncidentService } from '../../alerts/alert-incident.service';

// Phần của CMP-10 mà bộ lọc dùng: mở sự cố hub sau khi đã trả phản hồi.
export type HubIncidentOpener = Pick<AlertIncidentService, 'openIncident'>;

const STARTED_AT = Symbol('startedAt');

// Phần của request và response Express mà bộ lọc dùng (gói types của express không phải dependency trực tiếp).
interface TimedRequest {
  method: string;
  originalUrl: string;
  route?: { path?: string };
  [STARTED_AT]?: number;
}
interface JsonResponse {
  headersSent?: boolean;
  status(code: number): { json(body: unknown): void };
}

const MAX_ROUTE_PATH_LENGTH = 200;
// body-parser (http-errors) gắn `type` cho lỗi của nó: entity.parse.failed, entity.too.large, encoding.unsupported, charset.unsupported, request.aborted, ...
const PARSER_ERROR_TYPE = /^(entity|encoding|charset|request)\./;

interface Classified {
  status: number;
  code: string;
  details?: JsonValue;
}

function isHttpStatus(status: unknown): status is number {
  return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599;
}

const UNKNOWN_ERROR: Classified = { status: 500, code: ErrorCode.INTERNAL_ERROR };

// Chỉ tin trạng thái từ HttpException và lỗi của body-parser (JSON sai định dạng 400, vượt giới hạn 413, charset/encoding lạ 415).
// Object khác có `status` (lỗi axios/Gaxios của Google với 401/403/404, Error có .status) là lỗi bất ngờ: 500.
// Đối tượng lỗi có getter hay Proxy ném lỗi cũng rơi về 500, không thoát khỏi bộ lọc.
function classify(exception: unknown): Classified {
  try {
    if (exception instanceof HubFaultError) return { status: 503, code: ErrorCode.SERVICE_UNAVAILABLE };
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (!isHttpStatus(status)) return UNKNOWN_ERROR;
      if (exception instanceof AppError) {
        return { status, code: exception.code, ...(exception.details === undefined ? {} : { details: exception.details }) };
      }
      return { status, code: errorCodeForStatus(status) };
    }
    const google = translateGoogleFailure(exception);
    if (google) return google;
    const { type, status } = exception as { type?: unknown; status?: unknown };
    if (typeof type === 'string' && PARSER_ERROR_TYPE.test(type) && isHttpStatus(status)) {
      return { status, code: errorCodeForStatus(status) };
    }
  } catch {
    // rơi xuống UNKNOWN_ERROR
  }
  return UNKNOWN_ERROR;
}

// Proxy có trap getPrototypeOf ném lỗi thì không phải lỗi hub.
function asHubFault(exception: unknown): HubFaultError | undefined {
  try {
    return exception instanceof HubFaultError ? exception : undefined;
  } catch {
    return undefined;
  }
}

// Chỉ đường dẫn (mẫu route khi đã khớp), không query string: query có thể mang token. Cắt 200 ký tự để URL dài không phình log.
function routeOf(request: TimedRequest): string {
  const pattern = request.route?.path;
  const path = typeof pattern === 'string' ? pattern : request.originalUrl.split('?')[0];
  return `${request.method} ${path.slice(0, MAX_ROUTE_PATH_LENGTH)}`;
}

// SPEC-4/R-17, DSN-1/RZ-93: mọi lỗi trả thân chuẩn { code, message, referenceId } và ghi một dòng log cùng reference ID.
// Không đưa message, stack hay thân lỗi của thư viện (kể cả lỗi thô của Google) vào thân phản hồi hay log.
// Ngoại lệ duy nhất là AppError (code, details do mã ứng dụng viết); không bao giờ lấy details từ getResponse() của HttpException.
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: Logger,
    private readonly incidents?: HubIncidentOpener,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<TimedRequest>();
    const response = http.getResponse<JsonResponse>();
    const { status, code, details } = classify(exception);
    const referenceId = generateReferenceId();
    const startedAt = request[STARTED_AT];
    const entry = {
      route: routeOf(request),
      result: 'error',
      durationMs: startedAt === undefined ? 0 : Math.round(performance.now() - startedAt),
      referenceId,
      status,
      code,
      // Lỗi đến từ Google: dòng log chỉ ghi nguồn, không reason hay thông điệp của Google.
      ...(isGoogleFailure(exception) ? { upstream: 'google' } : {}),
    };
    try {
      this.logger.error({ ...entry, err: exception instanceof Error ? exception : undefined }, 'request failed');
    } catch {
      // Bộ che log đọc thuộc tính của lỗi; nếu lỗi có getter ném thì vẫn ghi dòng log, chỉ thiếu phần err.
      try {
        this.logger.error(entry, 'request failed');
      } catch {
        // log hỏng không được làm mất phản hồi
      }
    }
    const hubFault = asHubFault(exception);
    if (!response.headersSent) {
      response.status(status).json({
        code,
        // SPEC-4/R-11: người dùng của hub sự cố nhận thông báo riêng.
        message: hubFault ? hubUnreachableMessage(referenceId) : `${STANDARD_MESSAGE} Mã tham chiếu: ${referenceId}`,
        referenceId,
        ...(details === undefined ? {} : { details }),
      });
    }
    if (hubFault) this.openHubIncident(hubFault);
  }

  // SPEC-4/R-11, DSN-1/RZ-87: sau khi trả phản hồi giao CMP-10 mở sự cố (started_at = lúc request gặp lỗi); lỗi ghi hay gửi chỉ ghi log.
  private openHubIncident(fault: HubFaultError): void {
    try {
      this.incidents?.openIncident({ kind: 'hub', subject: fault.hubId, check: fault.step }, fault.occurredAt);
    } catch (error) {
      try {
        this.logger.error({ err: error instanceof Error ? error : undefined, hubId: fault.hubId }, 'Không mở được sự cố hub');
      } catch {
        // log hỏng không được làm mất phản hồi
      }
    }
  }
}

// AlertIncidentService của app nếu module của nó được nạp; thiếu thì lỗi hub vẫn trả 503 với thông báo, chỉ không mở sự cố.
function incidentServiceOf(app: NestExpressApplication): HubIncidentOpener | undefined {
  try {
    return app.get(AlertIncidentService, { strict: false });
  } catch {
    return undefined;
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
  app.useGlobalFilters(new HttpExceptionFilter(logger, incidentServiceOf(app)));
  // whitelist + forbidNonWhitelisted: trường thừa (role, isAdmin, ...) bị từ chối 400, không âm thầm bỏ để tránh mass-assignment; các task sau không được nới.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
}
