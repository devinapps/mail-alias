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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UploadController = exports.CreateUploadDto = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const upload_service_1 = require("./upload.service");
const STREAM_TYPE = 'application/offset+octet-stream';
class CreateUploadDto {
    draftId;
    name;
    size;
    contentType;
}
exports.CreateUploadDto = CreateUploadDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    __metadata("design:type", String)
], CreateUploadDto.prototype, "draftId", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    __metadata("design:type", String)
], CreateUploadDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], CreateUploadDto.prototype, "size", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], CreateUploadDto.prototype, "contentType", void 0);
// DSN-1/API-72, API-73, API-74. SPEC-3/R-20, SPEC-1/R-16: @Roles('alias'); tệp của alias khác nhận 404 như không có.
let UploadController = class UploadController {
    uploads;
    constructor(uploads) {
        this.uploads = uploads;
    }
    async create(request, body) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.uploads.create(session.accountId, { draftId: body.draftId, name: body.name, size: body.size, contentType: body.contentType ?? 'application/octet-stream' });
    }
    async append(request, response, uploadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        // Thân là byte thô: bộ đọc JSON chỉ chạm application/json, nên kiểu nội dung phải đúng để thân còn nguyên cho luồng.
        if (request.headers['content-type'] !== STREAM_TYPE)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
        const header = request.headers['upload-offset'];
        if (typeof header !== 'string' || !/^\d+$/.test(header))
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
        const offset = await this.uploads.append(session.accountId, uploadId, Number(header), request).catch((error) => {
            // Vượt giới hạn: request đã được xả, đóng kết nối sau 413.
            if (error instanceof error_codes_1.AppError && error.getStatus() === 413)
                response.setHeader('Connection', 'close');
            throw error;
        });
        response.setHeader('Upload-Offset', String(offset));
        return { offset };
    }
    // DSN-1/API-75: gỡ tệp, xóa bản tạm và trả hạn mức ngay; của alias khác 404 (SPEC-3/R-20).
    async remove(request, uploadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.uploads.remove(session.accountId, uploadId);
    }
    async offset(request, response, uploadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        response.setHeader('Upload-Offset', String(await this.uploads.offset(session.accountId, uploadId)));
        response.setHeader('Cache-Control', 'no-store');
    }
};
exports.UploadController = UploadController;
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, CreateUploadDto]),
    __metadata("design:returntype", Promise)
], UploadController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)(':uploadId'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Param)('uploadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Function, String]),
    __metadata("design:returntype", Promise)
], UploadController.prototype, "append", null);
__decorate([
    (0, common_1.Delete)(':uploadId'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('uploadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], UploadController.prototype, "remove", null);
__decorate([
    (0, common_1.Head)(':uploadId'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Param)('uploadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Function, String]),
    __metadata("design:returntype", Promise)
], UploadController.prototype, "offset", null);
exports.UploadController = UploadController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail/uploads'),
    __metadata("design:paramtypes", [upload_service_1.UploadService])
], UploadController);
