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
exports.PubsubOidcGuard = exports.JwtOidcVerifier = exports.OIDC_VERIFIER = exports.PUBSUB_OIDC_OPTIONS = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const session_guard_1 = require("../common/guards/session.guard");
const logger_1 = require("../common/logging/logger");
exports.PUBSUB_OIDC_OPTIONS = Symbol('PUBSUB_OIDC_OPTIONS');
exports.OIDC_VERIFIER = Symbol('OIDC_VERIFIER');
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
class OidcRejected extends Error {
}
function decodeJson(part) {
    try {
        const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
        if (typeof value === 'object' && value !== null && !Array.isArray(value))
            return value;
    }
    catch {
        // rơi xuống từ chối bên dưới
    }
    throw new OidcRejected();
}
// JWT RS256 bằng node:crypto. Chỉ nhận alg RS256 (không `none`, không HS256 ký bằng khóa công khai) và khóa RSA.
class JwtOidcVerifier {
    issuers;
    keys;
    clock;
    constructor(options) {
        this.keys = options.keys;
        this.clock = options.clock;
        this.issuers = options.issuers ?? GOOGLE_ISSUERS;
    }
    async verify(token, audience) {
        const parts = token.split('.');
        if (parts.length !== 3)
            throw new OidcRejected();
        const [head, body, signature] = parts;
        const header = decodeJson(head);
        if (header.alg !== 'RS256')
            throw new OidcRejected();
        const key = await this.keys(typeof header.kid === 'string' ? header.kid : undefined);
        if (!key || key.type !== 'public' || key.asymmetricKeyType !== 'rsa')
            throw new OidcRejected();
        if (!(0, node_crypto_1.verify)('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url')))
            throw new OidcRejected();
        const claims = decodeJson(body);
        const { iss, aud, exp } = claims;
        if (typeof iss !== 'string' || !this.issuers.includes(iss))
            throw new OidcRejected();
        if (!(aud === audience || (Array.isArray(aud) && aud.includes(audience))))
            throw new OidcRejected();
        // Hết hạn đúng lúc exp (không có dung sai).
        if (typeof exp !== 'number' || !(exp * 1000 > this.clock.now().getTime()))
            throw new OidcRejected();
        return claims;
    }
}
exports.JwtOidcVerifier = JwtOidcVerifier;
const BEARER = /^Bearer (\S+)$/i;
// Log phía server mang mã lý do tĩnh (không token, không claim): response luôn là 401 chung, nhưng vận hành cần phân biệt cấu hình thiếu
// với nguồn khóa hỏng. Từ chối thường (chữ ký, audience, hết hạn) là việc bình thường của kẻ gửi bậy nên không log ở đây.
let logger;
const log = () => (logger ??= (0, logger_1.createLogger)().child({ component: 'pubsub-oidc' }));
let PubsubOidcGuard = class PubsubOidcGuard {
    options;
    verifier;
    constructor(options, verifier) {
        this.options = options;
        this.verifier = verifier;
    }
    // Mọi lý do từ chối cùng một 401, không nêu lý do. Lỗi của cổng kiểm (ví dụ không lấy được khóa) cũng là 401: không mở khi không kiểm được.
    async canActivate(context) {
        const { audience, serviceAccount } = this.options;
        if (!audience || !serviceAccount) {
            log().error({ reason: 'config_missing' }, 'Gmail push bị từ chối: thiếu gmail_push.oidc_audience hoặc oidc_service_account');
            throw (0, session_guard_1.unauthorized)();
        }
        const header = context.switchToHttp().getRequest().headers?.authorization;
        const token = typeof header === 'string' ? BEARER.exec(header)?.[1] : undefined;
        if (token === undefined)
            throw (0, session_guard_1.unauthorized)();
        let claims;
        try {
            claims = await this.verifier.verify(token, audience);
        }
        catch (error) {
            if (!(error instanceof OidcRejected))
                log().error({ reason: 'verifier_error', err: error }, 'Gmail push bị từ chối: cổng kiểm token lỗi');
            throw (0, session_guard_1.unauthorized)();
        }
        if (claims.email_verified !== true || typeof claims.email !== 'string' || claims.email.toLowerCase() !== serviceAccount.toLowerCase()) {
            throw (0, session_guard_1.unauthorized)();
        }
        return true;
    }
};
exports.PubsubOidcGuard = PubsubOidcGuard;
exports.PubsubOidcGuard = PubsubOidcGuard = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(exports.PUBSUB_OIDC_OPTIONS)),
    __param(1, (0, common_1.Inject)(exports.OIDC_VERIFIER)),
    __metadata("design:paramtypes", [Object, Object])
], PubsubOidcGuard);
