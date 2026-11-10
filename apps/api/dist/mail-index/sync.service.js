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
exports.SyncService = void 0;
const common_1 = require("@nestjs/common");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const history_processor_1 = require("./history-processor");
const watch_service_1 = require("./watch.service");
const LIST_PAGE_SIZE = 500;
let logger;
const log = () => (logger ??= (0, logger_1.createLogger)().child({ component: 'mail-sync' }));
// DSN-1/CMP-07, DSN-1/API-81, DSN-1/RSK-02: đồng bộ chỉ mục thư của hub theo historyId. Mốc của từng hub nằm ở mail_sync_cursor (PLAN-4/TK-05).
let SyncService = class SyncService {
    pool;
    gmail;
    processor;
    profile;
    // Mỗi hub một hàng đợi: push và job định kỳ không bao giờ chạy chồng nhau trên cùng hub trong tiến trình này.
    chains = new Map();
    pending = new Set();
    constructor(pool, gmail, processor, profile) {
        this.pool = pool;
        this.gmail = gmail;
        this.processor = processor;
        this.profile = profile;
    }
    // DSN-1/API-81: nhận push và trả về ngay; history xử lý nền, lỗi chỉ được log (push mất hay lỗi đều được job định kỳ bù, DSN-1/RSK-02).
    // Địa chỉ không thuộc hub đang bật nào thì bỏ qua: thông điệp đúng dạng nhưng không có việc gì để làm.
    handlePush(emailAddress, historyId) {
        const work = this.findEnabledHub(emailAddress)
            .then(async (hub) => {
            if (hub !== undefined)
                await this.syncHub(hub, historyId);
        })
            .catch((error) => log().error({ err: error }, 'Không xử lý được history của Gmail push'))
            .finally(() => this.pending.delete(work));
        this.pending.add(work);
    }
    // Chờ mọi việc nền đang chạy (tắt máy êm, test).
    async idle() {
        while (this.pending.size > 0)
            await Promise.allSettled([...this.pending]);
    }
    async enabledHubs() {
        const { rows } = await this.pool.query("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
        return rows;
    }
    // `pushedHistoryId` là historyId trong thông điệp push (không có khi gọi từ job). Lỗi Gmail khác 404 ném nguyên vẹn, mốc không đổi.
    syncHub(hub, pushedHistoryId) {
        const run = (this.chains.get(hub.id) ?? Promise.resolve()).then(() => this.sync(hub, pushedHistoryId));
        const tail = run.then(() => undefined, () => undefined);
        this.chains.set(hub.id, tail);
        void tail.then(() => {
            if (this.chains.get(hub.id) === tail)
                this.chains.delete(hub.id);
        });
        return run;
    }
    async sync(hub, pushedHistoryId) {
        const cursor = await this.cursorOf(hub.id);
        if (cursor === undefined) {
            await this.rebuild(hub);
            return 'initial';
        }
        // historyId là số nguyên không dấu: so bằng BigInt, không so chuỗi.
        if (pushedHistoryId !== undefined && BigInt(pushedHistoryId) <= BigInt(cursor))
            return 'current';
        try {
            const result = await this.processor.processHistory(hub, cursor);
            await this.saveCursor(hub.id, result.historyId, false);
            return 'incremental';
        }
        catch (error) {
            // DSN-1/RSK-02: Gmail đã bỏ history ở mốc này (404) thì đồng bộ lại toàn hub.
            if (error instanceof gmail_mail_client_1.GmailApiError && error.status === 404) {
                await this.rebuild(hub);
                return 'resync';
            }
            throw error;
        }
    }
    // DSN-1/RSK-02: lập chỉ mục lại mọi thư của hub (kể cả Spam và Trash) rồi đặt mốc. Mốc lấy TRƯỚC khi liệt kê: thư tới trong lúc
    // liệt kê nằm sau mốc nên lần sau history vẫn thấy chúng. Chỉ upsert chỉ mục và ghi trạng thái đầu cho thư chưa có trạng thái:
    // alias_message_state không bao giờ bị xóa hay ghi đè (trạng thái đọc được giữ, DSN-1/RZ-50). Thư đã có trạng thái mà nay mang SPAM thì gỡ SPAM (SPEC-3/R-06).
    async rebuild(hub) {
        const ref = { flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub.address };
        const { historyId } = await this.profile.getProfile(ref);
        let pageToken;
        do {
            const page = await this.gmail.listMessages(ref, {
                includeSpamTrash: true,
                maxResults: LIST_PAGE_SIZE,
                ...(pageToken === undefined ? {} : { pageToken }),
            });
            await this.processor.reindexMessages(hub, page.messages.map((message) => message.id));
            pageToken = page.nextPageToken;
        } while (pageToken !== undefined);
        // Mốc cũ đã bị Gmail bỏ nên mốc mới được đặt dù nhỏ hơn.
        await this.saveCursor(hub.id, historyId, true);
    }
    async findEnabledHub(emailAddress) {
        const { rows } = await this.pool.query("SELECT id, address FROM hub WHERE address = lower($1) AND state = 'enabled'", [emailAddress]);
        return rows[0];
    }
    // history_id là bigint nhưng pg trả chuỗi.
    async cursorOf(hubId) {
        const { rows } = await this.pool.query('SELECT history_id::text AS history_id FROM mail_sync_cursor WHERE hub_id = $1', [hubId]);
        return rows[0]?.history_id;
    }
    // Mốc chỉ tiến lên trừ khi `force`; watch_expires_at không bị đụng tới.
    async saveCursor(hubId, historyId, force) {
        await this.pool.query(`INSERT INTO mail_sync_cursor (hub_id, history_id, updated_at) VALUES ($1, $2::bigint, now())
       ON CONFLICT (hub_id) DO UPDATE SET history_id = EXCLUDED.history_id, updated_at = EXCLUDED.updated_at
       ${force ? '' : 'WHERE mail_sync_cursor.history_id < EXCLUDED.history_id'}`, [hubId, historyId]);
    }
};
exports.SyncService = SyncService;
exports.SyncService = SyncService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(gmail_mail_client_1.GmailMailClient)),
    __param(2, (0, common_1.Inject)(history_processor_1.HistoryProcessor)),
    __param(3, (0, common_1.Inject)(watch_service_1.GMAIL_WATCH_API)),
    __metadata("design:paramtypes", [Function, gmail_mail_client_1.GmailMailClient,
        history_processor_1.HistoryProcessor, Object])
], SyncService);
