"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HttpExceptionFilter = void 0;
exports.configureHttp = configureHttp;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("./error-codes");
const google_error_translator_1 = require("./google-error-translator");
const reference_id_1 = require("./reference-id");
const STARTED_AT = Symbol('startedAt');
const MAX_ROUTE_PATH_LENGTH = 200;
// body-parser (http-errors) gắn `type` cho lỗi của nó: entity.parse.failed, entity.too.large, encoding.unsupported, charset.unsupported, request.aborted, ...
const PARSER_ERROR_TYPE = /^(entity|encoding|charset|request)\./;
function isHttpStatus(status) {
    return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599;
}
const UNKNOWN_ERROR = { status: 500, code: error_codes_1.ErrorCode.INTERNAL_ERROR };
// Chỉ tin trạng thái từ HttpException và lỗi của body-parser (JSON sai định dạng 400, vượt giới hạn 413, charset/encoding lạ 415).
// Object khác có `status` (lỗi axios/Gaxios của Google với 401/403/404, Error có .status) là lỗi bất ngờ: 500.
// Đối tượng lỗi có getter hay Proxy ném lỗi cũng rơi về 500, không thoát khỏi bộ lọc.
function classify(exception) {
    try {
        if (exception instanceof common_1.HttpException) {
            const status = exception.getStatus();
            if (!isHttpStatus(status))
                return UNKNOWN_ERROR;
            if (exception instanceof error_codes_1.AppError) {
                return { status, code: exception.code, ...(exception.details === undefined ? {} : { details: exception.details }) };
            }
            return { status, code: (0, error_codes_1.errorCodeForStatus)(status) };
        }
        const google = (0, google_error_translator_1.translateGoogleFailure)(exception);
        if (google)
            return google;
        const { type, status } = exception;
        if (typeof type === 'string' && PARSER_ERROR_TYPE.test(type) && isHttpStatus(status)) {
            return { status, code: (0, error_codes_1.errorCodeForStatus)(status) };
        }
    }
    catch {
        // rơi xuống UNKNOWN_ERROR
    }
    return UNKNOWN_ERROR;
}
// Chỉ đường dẫn (mẫu route khi đã khớp), không query string: query có thể mang token. Cắt 200 ký tự để URL dài không phình log.
function routeOf(request) {
    const pattern = request.route?.path;
    const path = typeof pattern === 'string' ? pattern : request.originalUrl.split('?')[0];
    return `${request.method} ${path.slice(0, MAX_ROUTE_PATH_LENGTH)}`;
}
// SPEC-4/R-17, DSN-1/RZ-93: mọi lỗi trả thân chuẩn { code, message, referenceId } và ghi một dòng log cùng reference ID.
// Không đưa message, stack hay thân lỗi của thư viện (kể cả lỗi thô của Google) vào thân phản hồi hay log.
// Ngoại lệ duy nhất là AppError (code, details do mã ứng dụng viết); không bao giờ lấy details từ getResponse() của HttpException.
let HttpExceptionFilter = class HttpExceptionFilter {
    logger;
    constructor(logger) {
        this.logger = logger;
    }
    catch(exception, host) {
        const http = host.switchToHttp();
        const request = http.getRequest();
        const response = http.getResponse();
        const { status, code, details } = classify(exception);
        const referenceId = (0, reference_id_1.generateReferenceId)();
        const startedAt = request[STARTED_AT];
        const entry = {
            route: routeOf(request),
            result: 'error',
            durationMs: startedAt === undefined ? 0 : Math.round(performance.now() - startedAt),
            referenceId,
            status,
            code,
            // Lỗi đến từ Google: dòng log chỉ ghi nguồn, không reason hay thông điệp của Google.
            ...((0, google_error_translator_1.isGoogleFailure)(exception) ? { upstream: 'google' } : {}),
        };
        try {
            this.logger.error({ ...entry, err: exception instanceof Error ? exception : undefined }, 'request failed');
        }
        catch {
            // Bộ che log đọc thuộc tính của lỗi; nếu lỗi có getter ném thì vẫn ghi dòng log, chỉ thiếu phần err.
            try {
                this.logger.error(entry, 'request failed');
            }
            catch {
                // log hỏng không được làm mất phản hồi
            }
        }
        if (response.headersSent)
            return;
        response.status(status).json({
            code,
            message: `${error_codes_1.STANDARD_MESSAGE} Mã tham chiếu: ${referenceId}`,
            referenceId,
            ...(details === undefined ? {} : { details }),
        });
    }
};
exports.HttpExceptionFilter = HttpExceptionFilter;
exports.HttpExceptionFilter = HttpExceptionFilter = __decorate([
    (0, common_1.Catch)(),
    __metadata("design:paramtypes", [Object])
], HttpExceptionFilter);
// DSN-1/RZ-93: bộ lọc lỗi toàn cục, ValidationPipe → 400, giới hạn body từ cấu hình → 413.
// Gọi trước khi app khởi tạo; app tạo với `bodyParser: false` để body parser dùng giới hạn của cấu hình.
function configureHttp(app, { bodyLimitBytes, logger }) {
    app.use((request, _response, next) => {
        request[STARTED_AT] = performance.now();
        next();
    });
    app.useBodyParser('json', { limit: bodyLimitBytes });
    app.useBodyParser('urlencoded', { limit: bodyLimitBytes, extended: true });
    app.useGlobalFilters(new HttpExceptionFilter(logger));
    // whitelist + forbidNonWhitelisted: trường thừa (role, isAdmin, ...) bị từ chối 400, không âm thầm bỏ để tránh mass-assignment; các task sau không được nới.
    app.useGlobalPipes(new common_1.ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
}
