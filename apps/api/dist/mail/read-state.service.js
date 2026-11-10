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
exports.ReadStateService = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const mail_alias_1 = require("./mail-alias");
const logger = (0, logger_1.createLogger)().child({ component: 'mail' });
// DSN-1/API-63: ghi đánh dấu lỗi là lỗi tạm thời 503; một câu UPDATE nên trạng thái không đổi và lần mở sau gọi lại (SPEC-3/R-16).
const unavailable = () => new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
// DSN-1/CMP-06, API-63, API-64, RZ-60. Quyền sở hữu của id hội thoại đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); câu UPDATE vẫn khóa
// theo alias của phiên nên không đường nào đổi thư của alias khác (SPEC-3/R-06).
let ReadStateService = class ReadStateService {
    accounts;
    pool;
    constructor(accounts, pool) {
        this.accounts = accounts;
        this.pool = pool;
    }
    // SPEC-3/R-16: mở hội thoại thì đặt read = true cho mọi thư của alias trong hội thoại (DSN-1/API-63).
    markRead(session, threadId) {
        return this.write(session, threadId, true);
    }
    // SPEC-3/R-16: Mark unread đặt read = false, bền qua tải lại trang vì nằm ở DB (DSN-1/API-64).
    markUnread(session, threadId) {
        return this.write(session, threadId, false);
    }
    // Thư alias đã gửi (sent_by_alias) luôn đã đọc: Mark unread không đặt nó chưa đọc (nếu không, thư gửi hiện chưa đọc ở Trash vì dấu theo view là bool_or(NOT read)).
    // Viết bằng `read = $3 OR sent_by_alias` thay vì lọc bỏ dòng gửi để rowCount vẫn đếm cả hội thoại chỉ có thư gửi (không bị nhận nhầm là 404).
    // Trạng thái chỉ ở alias_message_state của chính alias; không đọc hay sửa label UNREAD của Gmail (SPEC-3/R-06, R-16).
    async write(session, threadId, read) {
        // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn.
        (0, mail_alias_1.requireAliasAddress)((await this.accounts.findById(session.accountId))?.address);
        let rowCount;
        try {
            ({ rowCount } = await this.pool.query(`UPDATE alias_message_state s
            SET read = $3 OR s.sent_by_alias
           FROM account a
           JOIN message_index m ON m.hub_id = a.hub_id
          WHERE s.alias_id = $1 AND a.id = s.alias_id AND m.id = s.gmail_message_id AND m.thread_id = $2 AND s.view <> 'purged'`, [session.accountId, threadId, read]));
        }
        catch (error) {
            logger.warn({ err: error }, 'Ghi trạng thái đọc thất bại');
            throw unavailable();
        }
        // Không còn thư nào của alias (tồn tại ở guard nhưng mất ngay sau đó): cùng 404 (SPEC-3/R-04).
        if (!rowCount)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
    }
};
exports.ReadStateService = ReadStateService;
exports.ReadStateService = ReadStateService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Function])
], ReadStateService);
