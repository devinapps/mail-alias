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
exports.ThreadListService = exports.IndexedThreadListSource = exports.MAX_NEW_SINCE = exports.THREAD_LIST_SOURCE = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const mail_alias_1 = require("./mail-alias");
const thread_list_repository_1 = require("./thread-list.repository");
const thread_metadata_service_1 = require("./thread-metadata.service");
const thread_row_1 = require("./thread-row");
exports.THREAD_LIST_SOURCE = Symbol('THREAD_LIST_SOURCE');
// `l` nằm trong cursor nên trình duyệt sửa được: kẹp vào [now - 24 giờ, now] để l là 0, số âm hay tương lai không biến `newSince` thành quét cả view
// (mỗi trang một truy vấn GROUP BY toàn alias rồi gửi mọi id thư lên Gmail dùng chung hub). Tab mở lâu hơn 24 giờ chỉ thấy hội thoại mới của 24 giờ gần nhất.
const MAX_LISTED_AGE_MS = 24 * 60 * 60 * 1000;
// Trần cứng của `newSince`: tối đa 100 hội thoại mới nhất mỗi lần Load more, dù cửa sổ 24 giờ có nhiều hơn (hộp thư bận).
exports.MAX_NEW_SINCE = 100;
// `c` là cursor keyset của repository (base64url của JSON nhỏ): chỉ nhận ký tự base64url và độ dài có trần, phần còn lại do repository kiểm.
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const MAX_KEYSET_CURSOR_LENGTH = 512;
const encodeListCursor = (cursor) => Buffer.from(JSON.stringify(cursor)).toString('base64url');
function decodeListCursor(cursor) {
    let value;
    try {
        value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    }
    catch {
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
    }
    const { c, l } = (typeof value === 'object' && value !== null ? value : {});
    if (typeof c !== 'string' || c.length > MAX_KEYSET_CURSOR_LENGTH || !BASE64URL.test(c) || typeof l !== 'number' || !Number.isSafeInteger(l))
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
    return { c, l };
}
// Nguồn từ chỉ mục (TK-10): hội thoại của alias theo view, keyset theo (internalDate, thread_id). TK-11 thêm `listed_at` vào cursor
// và `newSince` vào Load more (SPEC-3/R-07, DSN-1/RZ-51); tiêu đề, snippet, người gửi do ThreadMetadataService bổ sung.
let IndexedThreadListSource = class IndexedThreadListSource {
    repository;
    constructor(repository) {
        this.repository = repository;
    }
    async page(query) {
        if (query.cursor === undefined) {
            const first = await this.repository.page(query.aliasId, query.view);
            return { threads: first.threads, nextCursor: first.nextCursor === null ? null : encodeListCursor({ c: first.nextCursor, l: Date.now() }) };
        }
        const { c, l } = decodeListCursor(query.cursor);
        const now = Date.now();
        const listedAt = Math.min(Math.max(l, now - MAX_LISTED_AGE_MS), now);
        const next = await this.repository.page(query.aliasId, query.view, c);
        return {
            threads: next.threads,
            nextCursor: next.nextCursor === null ? null : encodeListCursor({ c: next.nextCursor, l }),
            newSince: await this.newSince(query, listedAt),
        };
    }
    // Hội thoại có thư với internalDate > listed_at, mới nhất trước: đọc từ đầu danh sách tới khi gặp hội thoại không mới hơn mốc hoặc đủ MAX_NEW_SINCE.
    async newSince({ aliasId, view }, listedAt) {
        const found = [];
        let cursor;
        for (;;) {
            const page = await this.repository.page(aliasId, view, cursor);
            for (const row of page.threads) {
                if (row.internalDate <= listedAt)
                    return found;
                found.push(row);
                if (found.length >= exports.MAX_NEW_SINCE)
                    return found;
            }
            if (page.nextCursor === null)
                return found;
            cursor = page.nextCursor;
        }
    }
};
exports.IndexedThreadListSource = IndexedThreadListSource;
exports.IndexedThreadListSource = IndexedThreadListSource = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [thread_list_repository_1.ThreadListRepository])
], IndexedThreadListSource);
let ThreadListService = class ThreadListService {
    accounts;
    source;
    metadata;
    constructor(accounts, source, metadata) {
        this.accounts = accounts;
        this.source = source;
        this.metadata = metadata;
    }
    async list(session, view, cursor) {
        // SPEC-3/R-03: địa chỉ alias đọc từ tài khoản của phiên ở mỗi request, không từ query hay body; rỗng thì lỗi trước khi nguồn gọi Google.
        const account = await this.accounts.findById(session.accountId);
        const alias = (0, mail_alias_1.requireAliasAddress)(account?.address);
        const query = { aliasId: session.accountId, alias, view, ...(cursor === undefined ? {} : { cursor }) };
        const page = this.source ? await this.source.page(query) : { threads: [], nextCursor: null };
        if (!this.metadata)
            return page;
        // Hợp đồng của ThreadListSource: dòng chỉ mục.
        const rows = await this.metadata.enrich(session.accountId, alias, view, { threads: page.threads, ...(page.newSince ? { newSince: page.newSince } : {}) });
        // SPEC-3/R-08: hình dạng dòng theo view (Sent hiện "To:", không dấu chưa đọc).
        const shape = (row) => (0, thread_row_1.rowForView)(row, view);
        return { threads: rows.threads.map(shape), ...(rows.newSince ? { newSince: rows.newSince.map(shape) } : {}), nextCursor: page.nextCursor };
    }
};
exports.ThreadListService = ThreadListService;
exports.ThreadListService = ThreadListService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(exports.THREAD_LIST_SOURCE)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Object, thread_metadata_service_1.ThreadMetadataService])
], ThreadListService);
