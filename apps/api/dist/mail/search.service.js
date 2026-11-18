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
exports.SearchService = exports.SEARCH_PAGE_SIZE = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const mail_alias_1 = require("./mail-alias");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
const query_escape_1 = require("./query-escape");
const logger = (0, logger_1.createLogger)().child({ component: 'mail' });
// SPEC-3/R-25: mỗi trang 20 thư.
exports.SEARCH_PAGE_SIZE = 20;
// Gmail messages.list trả tối đa 500 id mỗi trang; đọc tối đa 10 trang (5000 thư khớp) cho mỗi lần tìm để một chuỗi quá rộng không quét cả hộp thư hub.
const GMAIL_LIST_PAGE = 500;
const MAX_LIST_PAGES = 10;
const MAX_ID_LENGTH = 128;
const METADATA_HEADERS = ['Subject', 'From'];
const badCursor = () => new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
const unavailable = () => new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
// Cursor mờ với trình duyệt (SPEC-3/R-03): base64url của vị trí thư cuối đã hiện. Không mang chuỗi tìm: chuỗi do trình duyệt gửi lại mỗi trang.
const encodeCursor = ({ internalDate, id }) => Buffer.from(JSON.stringify({ d: internalDate, i: id })).toString('base64url');
function decodeCursor(cursor) {
    let value;
    try {
        value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    }
    catch {
        throw badCursor();
    }
    const { d, i } = (typeof value === 'object' && value !== null ? value : {});
    if (typeof d !== 'number' || !Number.isSafeInteger(d) || typeof i !== 'string' || i.length > MAX_ID_LENGTH || !mail_ownership_lookup_1.ID_FORMAT.test(i))
        throw badCursor();
    return { internalDate: d, id: i };
}
const header = (headers, name) => headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value ?? '';
// DSN-1/API-80, RZ-69, CMP-06.
let SearchService = class SearchService {
    accounts;
    pool;
    client;
    constructor(accounts, pool, client) {
        this.accounts = accounts;
        this.pool = pool;
        this.client = client;
    }
    async search(session, q, cursor) {
        // SPEC-3/R-03: địa chỉ alias đọc từ tài khoản của phiên, rỗng thì lỗi trước khi chạm Google.
        const account = await this.accounts.findById(session.accountId);
        (0, mail_alias_1.requireAliasAddress)(account?.address);
        const after = cursor === undefined ? undefined : decodeCursor(cursor);
        // SPEC-3/R-25: chuỗi rỗng không có gì để tìm: không gọi Google, không trả thư nào (SPEC-3/AC-80).
        const term = (0, query_escape_1.escapeSearchTerm)(q);
        if (term === '')
            return { results: [], nextCursor: null };
        if (!this.client)
            throw unavailable();
        const hub = await this.hubAddress(session.accountId);
        const candidates = await this.matchingIds(hub, term);
        const rows = await this.ownedPage(session.accountId, candidates, after);
        const page = rows.slice(0, exports.SEARCH_PAGE_SIZE);
        const last = page.at(-1);
        return {
            results: await this.describe(hub, page),
            nextCursor: rows.length > exports.SEARCH_PAGE_SIZE && last ? encodeCursor(last) : null,
        };
    }
    async hubAddress(aliasId) {
        const { rows } = await this.pool.query('SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [aliasId]);
        if (!rows[0])
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.INTERNAL_ERROR, 500);
        return rows[0].address;
    }
    // Id thư của cả hộp thư hub khớp từ khóa (SPEC-3/R-25): Gmail không biết alias nên đây chỉ là ứng viên; Spam và Trash không được tìm (includeSpamTrash tắt).
    async matchingIds(hub, term) {
        const ids = new Set();
        try {
            let pageToken;
            for (let pages = 0; pages < MAX_LIST_PAGES; pages += 1) {
                const page = await this.client.listMessages({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub }, { q: term, maxResults: GMAIL_LIST_PAGE, ...(pageToken === undefined ? {} : { pageToken }) });
                for (const { id } of page.messages)
                    ids.add(id);
                if (page.nextPageToken === undefined)
                    break;
                pageToken = page.nextPageToken;
            }
        }
        catch (error) {
            logger.warn({ err: error }, 'Tìm thư: lệnh list của Gmail thất bại');
            throw unavailable();
        }
        return [...ids];
    }
    // SPEC-3/R-25, DSN-1/RZ-69: lọc lại qua alias_message_state của alias, chỉ view active hoặc imported, mới nhất trước theo internalDate rồi id, keyset;
    // lấy dư một thư để biết còn trang sau.
    async ownedPage(aliasId, ids, after) {
        if (ids.length === 0)
            return [];
        const params = [aliasId, ids];
        let seek = '';
        if (after) {
            params.push(after.internalDate, after.id);
            seek = 'AND (m.internal_date < $3 OR (m.internal_date = $3 AND m.id > $4))';
        }
        params.push(exports.SEARCH_PAGE_SIZE + 1);
        const { rows } = await this.pool.query(`SELECT m.id, m.thread_id, m.internal_date
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND s.view IN ('active', 'imported') AND m.id = ANY($2::text[]) ${seek}
        ORDER BY m.internal_date DESC, m.id
        LIMIT $${params.length}`, params);
        return rows.map((row) => ({ id: row.id, threadId: row.thread_id, internalDate: Number(row.internal_date) }));
    }
    // Tiêu đề, snippet, người gửi: một lệnh batch cho các thư của trang. Thư chỉ mục còn mà Gmail đã xóa (404) bị bỏ qua; lỗi khác là 503 (SPEC-3/R-09).
    async describe(hub, page) {
        if (page.length === 0)
            return [];
        let items;
        try {
            items = await this.client.batchGetMetadata({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub }, page.map((row) => row.id), METADATA_HEADERS);
        }
        catch (error) {
            logger.warn({ err: error }, 'Tìm thư: lệnh batch metadata thất bại');
            throw unavailable();
        }
        const byId = new Map();
        for (const item of items) {
            if (!('error' in item))
                byId.set(item.id, { snippet: item.message.snippet ?? '', headers: item.message.payload?.headers });
            else if (item.error.status !== 404)
                throw unavailable();
        }
        return page.flatMap((row) => {
            const message = byId.get(row.id);
            return message ? [{ ...row, subject: header(message.headers, 'Subject'), snippet: message.snippet, from: header(message.headers, 'From') }] : [];
        });
    }
};
exports.SearchService = SearchService;
exports.SearchService = SearchService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Function, gmail_mail_client_1.GmailMailClient])
], SearchService);
