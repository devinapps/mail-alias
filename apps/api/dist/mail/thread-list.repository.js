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
exports.ThreadListRepository = exports.VIEW_FILTER = exports.THREAD_PAGE_SIZE = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
// SPEC-3/R-07: mỗi trang 20 hội thoại.
exports.THREAD_PAGE_SIZE = 20;
// DSN-1/DM-28 (dùng chung với chi tiết hội thoại để số thư ở danh sách và số thẻ khi mở luôn khớp): view active tách Inbox và Sent bằng cờ sent_by_alias của alias; ba view còn lại là giá trị enum tương ứng.
exports.VIEW_FILTER = {
    inbox: "s.view = 'active' AND NOT s.sent_by_alias",
    sent: "s.view = 'active' AND s.sent_by_alias",
    spam: "s.view = 'spam'",
    trash: "s.view = 'trash'",
    imported: "s.view = 'imported'",
};
// Cursor mờ với trình duyệt (SPEC-3/R-03): base64url của vị trí hội thoại cuối đã hiện.
function encodeCursor({ internalDate, threadId }) {
    return Buffer.from(JSON.stringify({ d: internalDate, t: threadId })).toString('base64url');
}
const badCursor = () => new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
// Id hội thoại Gmail dài 16 ký tự hex; 128 là trần rộng. `t` do trình duyệt sửa được nên chỉ nhận dạng id (ID_FORMAT, không có byte NUL mà Postgres từ chối
// bằng lỗi 22021, thành 500 thay vì 400) và có giới hạn độ dài.
const MAX_THREAD_ID_LENGTH = 128;
function decodeCursor(cursor) {
    let value;
    try {
        value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    }
    catch {
        throw badCursor();
    }
    const { d, t } = (typeof value === 'object' && value !== null ? value : {});
    if (typeof d !== 'number' || !Number.isSafeInteger(d) || typeof t !== 'string' || t.length > MAX_THREAD_ID_LENGTH || !mail_ownership_lookup_1.ID_FORMAT.test(t))
        throw badCursor();
    return { internalDate: d, threadId: t };
}
// DSN-1/RZ-51, CMP-06: truy vấn chỉ mục. Hub lấy từ tài khoản alias, không từ trình duyệt.
let ThreadListRepository = class ThreadListRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // Hội thoại của alias ở view, nhóm theo thread, mới nhất (max internalDate) trước rồi thread id (khớp chỉ mục
    // message_index (hub_id, internal_date DESC, thread_id)); keyset (internalDate, thread_id) nên mọi trang trừ trang cuối
    // có đúng 20 hội thoại của alias dù hub có thư của alias cùng hub xen kẽ, và Load more tiếp ngay sau hội thoại cuối, không trùng, không sót.
    async page(aliasId, view, cursor) {
        const params = [aliasId];
        // SPEC-3/R-07, AC-90: Inbox gồm hội thoại có ít nhất một thư đến (active, không phải của alias), nhưng thư alias đã gửi trong đó vẫn tính vào
        // ngày mới nhất, nên trả lời đẩy hội thoại lên đầu; danh sách thư và số thư vẫn chỉ đếm thư đến (theo VIEW_FILTER.inbox).
        const where = view === 'inbox' ? "s.view = 'active'" : exports.VIEW_FILTER[view];
        const own = view === 'inbox' ? 'NOT s.sent_by_alias' : 'true';
        const conditions = view === 'inbox' ? ['bool_or(NOT s.sent_by_alias)'] : [];
        if (cursor !== undefined) {
            const after = decodeCursor(cursor);
            params.push(after.internalDate, after.threadId);
            conditions.push('(max(m.internal_date) < $2 OR (max(m.internal_date) = $2 AND m.thread_id > $3))');
        }
        const having = conditions.length > 0 ? `HAVING ${conditions.join(' AND ')}` : '';
        params.push(exports.THREAD_PAGE_SIZE + 1);
        const { rows } = await this.pool.query(`SELECT m.thread_id,
              max(m.internal_date) AS last_date,
              array_agg(m.id ORDER BY m.internal_date DESC, m.id DESC) FILTER (WHERE ${own}) AS message_ids,
              bool_or(NOT s.read) AS unread
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND ${where}
        GROUP BY m.thread_id
        ${having}
        ORDER BY last_date DESC, m.thread_id
        LIMIT $${params.length}`, params);
        // Lấy dư một hội thoại để biết còn trang sau không: đúng 20 hội thoại thì không có Load more (SPEC-3/AC-15).
        const threads = rows.slice(0, exports.THREAD_PAGE_SIZE).map((row) => ({
            threadId: row.thread_id,
            internalDate: Number(row.last_date),
            messageIds: row.message_ids,
            unread: row.unread,
        }));
        const last = threads.at(-1);
        return {
            threads,
            nextCursor: rows.length > exports.THREAD_PAGE_SIZE && last ? encodeCursor({ internalDate: last.internalDate, threadId: last.threadId }) : null,
        };
    }
};
exports.ThreadListRepository = ThreadListRepository;
exports.ThreadListRepository = ThreadListRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], ThreadListRepository);
