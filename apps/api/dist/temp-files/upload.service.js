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
exports.UploadService = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const quota_service_1 = require("./quota.service");
const staged_file_repository_1 = require("./staged-file.repository");
const temp_file_store_1 = require("./temp-file-store");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
// DSN-1/API-72..74, RZ-63: tải tệp lên tiếp tục được theo offset. Hạn mức (tổng thư 25 MB, tổng chưa gửi 50 MB) do QuotaService kiểm lúc giữ chỗ (TK-39).
let UploadService = class UploadService {
    files;
    store;
    pool;
    quota;
    // Mỗi tệp một lần ghi tại một thời điểm: PATCH song song trên cùng uploadId nhận 409 thay vì ghi chồng.
    writing = new Set();
    constructor(files, store, pool, quota) {
        this.files = files;
        this.store = store;
        this.pool = pool;
        this.quota = quota;
    }
    async create(aliasId, input) {
        // SPEC-3/R-19: kích thước khai báo vượt 26 214 400 byte bị từ chối trước khi nhận byte nào.
        if (input.size > temp_file_store_1.MAX_UPLOAD_BYTES)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.PAYLOAD_TOO_LARGE, 413);
        const id = (0, node_crypto_1.randomUUID)();
        await this.quota.reserve({ id, aliasId, draftId: input.draftId, originalName: input.name, size: input.size, contentType: input.contentType, diskPath: this.store.pathFor(id) });
        return { uploadId: id, offset: 0 };
    }
    // SPEC-3/R-20, DSN-1/API-75: xóa dòng (trả hạn mức) rồi xóa byte trên đĩa; của alias khác coi như không có.
    async remove(aliasId, uploadId) {
        const file = UUID.test(uploadId) ? await this.files.find(aliasId, uploadId) : undefined;
        if (!file)
            throw notFound();
        await this.files.delete(file.id);
        await this.store.remove(file.diskPath);
    }
    // DSN-1/API-71: đóng bản soạn xóa mọi tệp của bản soạn đó, chỉ của alias gọi (SPEC-3/R-20).
    async removeDraft(aliasId, draftId) {
        const { rows } = await this.pool.query('DELETE FROM staged_file WHERE alias_id = $1 AND draft_id = $2 RETURNING disk_path', [aliasId, draftId]);
        await Promise.all(rows.map((row) => this.store.remove(row.disk_path)));
    }
    async offset(aliasId, uploadId) {
        const file = UUID.test(uploadId) ? await this.files.find(aliasId, uploadId) : undefined;
        if (!file)
            throw notFound();
        return file.bytesReceived;
    }
    async append(aliasId, uploadId, offset, body) {
        const file = UUID.test(uploadId) ? await this.files.find(aliasId, uploadId) : undefined;
        if (!file)
            throw notFound();
        if (this.writing.has(file.id))
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.CONFLICT, 409, { offset: file.bytesReceived });
        this.writing.add(file.id);
        try {
            // SPEC-3/R-19: offset sai là 409 kèm offset đúng để client tiếp tục.
            if (offset !== file.bytesReceived)
                throw new error_codes_1.AppError(error_codes_1.ErrorCode.CONFLICT, 409, { offset: file.bytesReceived });
            // SPEC-3/R-19: server đếm byte thực, không tin Content-Length; byte vượt kích thước khai báo (đã được giữ chỗ trong hạn mức) bị từ chối.
            const result = await this.store.append(file.diskPath, body, Math.min(temp_file_store_1.MAX_UPLOAD_BYTES, file.size) - file.bytesReceived);
            if (result.exceeded) {
                // SPEC-3/R-19: vượt thì xóa phần đã nhận (cả các lần trước) và dòng metadata, tệp không được tính vào 50 MB.
                await this.store.remove(file.diskPath);
                await this.files.delete(file.id);
                throw new error_codes_1.AppError(error_codes_1.ErrorCode.PAYLOAD_TOO_LARGE, 413);
            }
            const received = file.bytesReceived + result.written;
            // Ngắt giữa chừng: giữ phần đã ghi để HEAD trả offset và tải tiếp (SPEC-3/R-19, AC-42).
            await this.files.setReceived(file.id, received);
            return received;
        }
        finally {
            this.writing.delete(file.id);
        }
    }
};
exports.UploadService = UploadService;
exports.UploadService = UploadService = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(3, (0, common_1.Inject)(quota_service_1.QuotaService)),
    __metadata("design:paramtypes", [staged_file_repository_1.StagedFileRepository,
        temp_file_store_1.TempFileStore, Function, quota_service_1.QuotaService])
], UploadService);
