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
exports.MailOwnershipLookup = exports.ID_FORMAT = exports.MAIL_OBJECT = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// Loại đối tượng mail mà AliasIsolationGuard hỏi (khai bằng @IsolatedObject).
exports.MAIL_OBJECT = { thread: 'mail.thread', message: 'mail.message' };
// Id thư và hội thoại Gmail là chuỗi hex; chỉ nhận ký tự chữ, số, gạch dưới và gạch nối. Id khác dạng là sai định dạng và không chạm DB.
// Byte NUL (từ đường dẫn mã hóa phần trăm) cũng không bao giờ tới Postgres vì Postgres từ chối nó bằng lỗi, thành 500 thay vì 404 (DSN-1/RZ-48).
exports.ID_FORMAT = /^[A-Za-z0-9_-]+$/;
// SPEC-3/R-04, DSN-1/RZ-48: tra sở hữu theo cặp alias và id trong bảng alias_message_state, nên chỉ thư có dòng trạng thái của chính alias mới thuộc alias.
// Thư của alias cùng hub, thư đã purged và id lạ đều trả false như nhau.
let MailOwnershipLookup = class MailOwnershipLookup {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async owns(kind, aliasId, id) {
        if (!exports.ID_FORMAT.test(id))
            return false;
        if (kind === exports.MAIL_OBJECT.message) {
            const { rowCount } = await this.pool.query("SELECT 1 FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2 AND view <> 'purged'", [aliasId, id]);
            return rowCount !== null && rowCount > 0;
        }
        if (kind === exports.MAIL_OBJECT.thread) {
            // Hội thoại của alias là hội thoại có ít nhất một thư của alias (SPEC-3/R-05); thread_id nằm ở chỉ mục của hub của alias.
            const { rowCount } = await this.pool.query(`SELECT 1
           FROM alias_message_state s
           JOIN account a ON a.id = s.alias_id
           JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
          WHERE s.alias_id = $1 AND m.thread_id = $2 AND s.view <> 'purged'
          LIMIT 1`, [aliasId, id]);
            return rowCount !== null && rowCount > 0;
        }
        return false;
    }
};
exports.MailOwnershipLookup = MailOwnershipLookup;
exports.MailOwnershipLookup = MailOwnershipLookup = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], MailOwnershipLookup);
