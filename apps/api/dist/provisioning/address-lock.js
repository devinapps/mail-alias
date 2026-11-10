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
exports.AddressLock = exports.processing = exports.PROCESSING_CODE = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
// SPEC-2/R-04: địa chỉ đang được xử lý (tạo, gửi lại, chuyển hoặc xóa) hay hub chỉ còn chỗ cuối mà một lần cấp phát đang giữ. HTTP 409, web ánh xạ thành "đang xử lý".
exports.PROCESSING_CODE = 'PROCESSING';
const processing = () => new error_codes_1.AppError(exports.PROCESSING_CODE, 409);
exports.processing = processing;
// DSN-1/RZ-25 bước 1: khóa tư vấn theo địa chỉ, không chờ. Giữ suốt `fn` (cả lần tạo, gửi lại, chuyển hay xóa địa chỉ đó), nhả ở finally;
// tiến trình chết thì kết nối đóng và PostgreSQL nhả khóa (withSessionAdvisoryLock). Không lấy được thì 409 "đang xử lý", `fn` không chạy.
let AddressLock = class AddressLock {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async run(address, fn) {
        // SPEC-1/R-01: địa chỉ không phân biệt hoa thường nên hai cách viết cùng một khóa.
        const result = await (0, transaction_1.withSessionAdvisoryLock)(this.pool, `addr:${address.trim().toLowerCase()}`, fn);
        if (!result.acquired)
            throw (0, exports.processing)();
        return result.value;
    }
};
exports.AddressLock = AddressLock;
exports.AddressLock = AddressLock = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], AddressLock);
