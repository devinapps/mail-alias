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
exports.SessionService = exports.SESSION_TTL_SECONDS = exports.SESSION_CLOCK = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const session_cookie_1 = require("../common/session-cookie");
const session_repository_1 = require("./session.repository");
exports.SESSION_CLOCK = Symbol('SESSION_CLOCK');
// SESSION_TTL từ cấu hình (DSN-1/DM-10, IC-07), tính bằng giây.
exports.SESSION_TTL_SECONDS = Symbol('SESSION_TTL_SECONDS');
const TOKEN_BYTES = 32;
// 32 byte base64url không đệm = 43 ký tự; mọi thứ khác không bao giờ là token của app nên khỏi hỏi DB.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const hashToken = (token) => (0, node_crypto_1.createHash)('sha256').update(token).digest();
let SessionService = class SessionService {
    repository;
    ttlSeconds;
    clock;
    constructor(repository, ttlSeconds, clock) {
        this.repository = repository;
        this.ttlSeconds = ttlSeconds;
        this.clock = clock;
    }
    // DSN-1/DM-08..DM-10: expires_at = created_at + SESSION_TTL; chỉ đường mở phiên (API-01) được gọi hàm này.
    async create(accountId, tx) {
        const token = (0, node_crypto_1.randomBytes)(TOKEN_BYTES).toString('base64url');
        const createdAt = this.clock.now();
        const expiresAt = new Date(createdAt.getTime() + this.ttlSeconds * 1000);
        await this.repository.insert(hashToken(token), accountId, createdAt, expiresAt, tx);
        return { token, expiresAt, cookie: (0, session_cookie_1.sessionCookie)(token, expiresAt) };
    }
    // DSN-1/RZ-10: kết thúc mọi phiên của một tài khoản. PHẢI gọi trong cùng giao dịch với đổi hoặc đặt lại mật khẩu, đổi vai trò, đổi hub, tắt
    // tài khoản; KHÔNG gọi khi đổi display_name. Xóa cứng tài khoản xóa phiên qua cascade (không cần gọi).
    endAll(tx, accountId) {
        return this.repository.revokeAll(accountId, tx);
    }
    // DSN-1/RZ-10: retire hub kết thúc phiên của mọi alias của hub, cùng giao dịch với việc retire.
    endAllForHub(tx, hubId) {
        return this.repository.revokeAllForHub(hubId, tx);
    }
    // SPEC-1/R-09: thu hồi phiên của token; token sai định dạng hay không có dòng thì không có gì để thu hồi (null), không phải lỗi.
    async revoke(token, tx) {
        if (!TOKEN_FORMAT.test(token))
            return null;
        return this.repository.revoke(hashToken(token), tx);
    }
    // SPEC-1/R-05, R-07: chỉ token có dòng trong `session` và chưa hết hạn.
    resolve(token) {
        if (!TOKEN_FORMAT.test(token))
            return Promise.resolve(null);
        return this.repository.findLive(hashToken(token), this.clock.now());
    }
};
exports.SessionService = SessionService;
exports.SessionService = SessionService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(exports.SESSION_TTL_SECONDS)),
    __param(2, (0, common_1.Inject)(exports.SESSION_CLOCK)),
    __metadata("design:paramtypes", [session_repository_1.SessionRepository, Number, Object])
], SessionService);
