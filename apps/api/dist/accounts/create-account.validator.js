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
exports.CreateAccountValidator = exports.invalidAccountInput = exports.MAX_DISPLAY_NAME_LENGTH = exports.INVALID_ACCOUNT_INPUT_CODE = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
const error_codes_1 = require("../common/errors/error-codes");
const account_repository_1 = require("./account.repository");
const ports_1 = require("./ports");
// SPEC-2/R-02, DSN-1/RZ-23: kiểm đầu vào tạo tài khoản (DSN-1/API-31 alias, DSN-1/API-32 login admin) theo bảng quyết định của R-02.
// Thuần: không INSERT, không gọi Google; chạy trước cả hai. Mọi lỗi được gom, không dừng ở lỗi đầu tiên (một phản hồi 400 nêu tất cả).
exports.INVALID_ACCOUNT_INPUT_CODE = 'INVALID_ACCOUNT_INPUT';
exports.MAX_DISPLAY_NAME_LENGTH = 100;
// Một 400 duy nhất cho mọi lỗi. details.errors đi nguyên vào thân phản hồi (AppError.details).
const invalidAccountInput = (errors) => new error_codes_1.AppError(exports.INVALID_ACCOUNT_INPUT_CODE, 400, { errors: errors });
exports.invalidAccountInput = invalidAccountInput;
// Local-part dạng dot-atom của RFC 5322 (atext, không dấu chấm đầu, cuối hay liên tiếp), tối đa 64 ký tự (RFC 5321). Domain là phần còn lại sau @ duy nhất.
const LOCAL_PART = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const MAX_LOCAL_PART = 64;
// Cùng dạng hostname mà schema cấu hình đòi cho domain được phép (config.schema.ts); domain sai dạng là lỗi định dạng, không phải lỗi "ngoài domain".
const DOMAIN_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const field = (body, name) => (typeof body === 'object' && body !== null ? body[name] : undefined);
let CreateAccountValidator = class CreateAccountValidator {
    passwordPolicy;
    allowedDomains;
    constructor(config, passwordPolicy) {
        this.passwordPolicy = passwordPolicy;
        this.allowedDomains = new Set(config.company.allowed_domains);
    }
    validate(kind, body) {
        const errors = {};
        // Bỏ trắng hai đầu rồi lowercase (cùng normalizeAddress với lúc đăng nhập), sau đó mới kiểm định dạng và domain.
        const rawAddress = field(body, 'address');
        const address = typeof rawAddress === 'string' ? (0, account_repository_1.normalizeAddress)(rawAddress) : '';
        const addressError = this.checkAddress(address);
        if (addressError !== undefined)
            errors.address = [addressError];
        // Bỏ trắng hai đầu, chuẩn hóa NFC, rồi đếm điểm mã (không đếm đơn vị UTF-16): giá trị lưu là dạng NFC đã đếm.
        const rawName = field(body, 'display_name');
        const displayName = typeof rawName === 'string' ? rawName.trim().normalize('NFC') : '';
        if (displayName === '')
            errors.display_name = ['empty'];
        else if ([...displayName].length > exports.MAX_DISPLAY_NAME_LENGTH)
            errors.display_name = ['too_long'];
        let hubId;
        if (kind === 'alias') {
            const rawHub = field(body, 'hub_id');
            const candidate = typeof rawHub === 'string' ? rawHub.trim() : '';
            if (candidate === '')
                errors.hub_id = ['required'];
            else if (!UUID.test(candidate))
                errors.hub_id = ['not_found'];
            else
                hubId = candidate.toLowerCase();
        }
        // Mật khẩu không bị bỏ trắng hay chuẩn hóa: cổng chính sách nhận nguyên văn (SPEC-1/R-04). Không phải chuỗi thì coi như rỗng để cổng nêu các luật thiếu.
        const rawPassword = field(body, 'password');
        const password = typeof rawPassword === 'string' ? rawPassword : '';
        const violations = this.passwordPolicy.validate(password);
        if (violations.length > 0)
            errors.password = [...violations];
        if (Object.keys(errors).length > 0)
            return { ok: false, errors };
        return { ok: true, value: { address, displayName, password, ...(hubId === undefined ? {} : { hubId }) } };
    }
    checkAddress(address) {
        const at = address.indexOf('@');
        if (at === -1 || at !== address.lastIndexOf('@'))
            return 'invalid_format';
        const local = address.slice(0, at);
        if (local.length > MAX_LOCAL_PART || !LOCAL_PART.test(local))
            return 'invalid_format';
        const domain = address.slice(at + 1);
        if (!DOMAIN_NAME.test(domain))
            return 'invalid_format';
        return this.allowedDomains.has(domain) ? undefined : 'domain_not_allowed';
    }
};
exports.CreateAccountValidator = CreateAccountValidator;
exports.CreateAccountValidator = CreateAccountValidator = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(config_module_1.CONFIG)),
    __param(1, (0, common_1.Inject)(ports_1.PASSWORD_POLICY_PORT)),
    __metadata("design:paramtypes", [Object, Object])
], CreateAccountValidator);
