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
exports.AdminLoginService = exports.ACCOUNT_ADDRESS_EXISTS = void 0;
const common_1 = require("@nestjs/common");
const password_hasher_1 = require("../auth/password-hasher");
const error_codes_1 = require("../common/errors/error-codes");
const google_flow_1 = require("../google/google-flow");
const directory_conflict_checker_1 = require("../provisioning/directory-conflict.checker");
const account_repository_1 = require("./account.repository");
// Địa chỉ đã có dòng account trong app (kể cả khi directory Google trống): do người làm đặt vì SPEC-2/R-03 chỉ nêu xung đột ở directory.
exports.ACCOUNT_ADDRESS_EXISTS = 'ACCOUNT_ADDRESS_EXISTS';
const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';
const UNIQUE_VIOLATION = '23505';
// SPEC-2/X-02: tạo login admin. Đầu vào đã qua CreateAccountValidator (R-02). Admin không có hộp thư nên Google chỉ bị ĐỌC (kiểm directory, R-03):
// không group, không send-as, không slot_reservation (R-11: tải hub không đổi), và enabled ngay (S-02) thay vì qua setup incomplete.
let AdminLoginService = class AdminLoginService {
    accounts;
    hasher;
    directory;
    constructor(accounts, hasher, directory) {
        this.accounts = accounts;
        this.hasher = hasher;
        this.directory = directory;
    }
    async create(input) {
        if (this.directory === undefined)
            throw new error_codes_1.AppError(NOT_IMPLEMENTED_CODE, 501);
        // SPEC-2/R-03: kiểm directory TRƯỚC khi ghi, không truyền `resend` (đó là ngoại lệ riêng của lần gửi lại alias). Có chủ thì 409, chưa ghi gì.
        await this.directory.assertAddressFree(google_flow_1.GOOGLE_FLOW.hub, { address: input.address });
        const passwordHash = await this.hasher.hash(input.password);
        try {
            const account = await this.accounts.insert({
                address: input.address,
                displayName: input.displayName,
                role: 'admin',
                state: 'enabled',
                passwordHash,
                hubId: null,
            });
            return { account_id: account.id, state: 'enabled', hub: null };
        }
        catch (error) {
            if (typeof error === 'object' && error !== null && error.code === UNIQUE_VIOLATION)
                throw new error_codes_1.AppError(exports.ACCOUNT_ADDRESS_EXISTS, 409);
            throw error;
        }
    }
};
exports.AdminLoginService = AdminLoginService;
exports.AdminLoginService = AdminLoginService = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Optional)()),
    __param(2, (0, common_1.Inject)(directory_conflict_checker_1.DirectoryConflictChecker)),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository,
        password_hasher_1.PasswordHasher,
        directory_conflict_checker_1.DirectoryConflictChecker])
], AdminLoginService);
