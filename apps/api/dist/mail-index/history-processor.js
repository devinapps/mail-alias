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
exports.HistoryProcessor = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const address_1 = require("./address");
const mail_index_repository_1 = require("./mail-index.repository");
const state_writer_1 = require("./state-writer");
// Bcc không bao giờ được hỏi (DSN-1/RZ-45: Bcc không lưu).
const HEADERS = ['From', 'To', 'Cc', 'Delivered-To'];
const BATCH_SIZE = 100;
// DSN-1/CMP-07, DSN-1/RZ-45, DSN-1/RZ-50: đọc history Gmail của hub, lập chỉ mục metadata và dựng trạng thái đầu cho alias thỏa SPEC-3/R-01.
let HistoryProcessor = class HistoryProcessor {
    pool;
    gmail;
    repository;
    states;
    constructor(pool, gmail, repository, states) {
        this.pool = pool;
        this.gmail = gmail;
        this.repository = repository;
        this.states = states;
    }
    // Thư mới (messageAdded) và label SPAM mới gắn (labelAdded) kể từ startHistoryId. Lỗi Gmail (kể cả historyId hết hạn, 404) ném nguyên vẹn để người gọi quyết định.
    async processHistory(hub, startHistoryId) {
        const ref = { flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub.address };
        const ids = new Set();
        const spammed = new Set();
        // SPEC-3/R-06: nhãn lúc thư tới (record messagesAdded) quyết định spam; nhãn hiện tại của Gmail có thể đã bị Google gắn SPAM sau đó.
        const arrivalSpam = new Map();
        let historyId = startHistoryId;
        let pageToken;
        do {
            const page = await this.gmail.listHistory(ref, {
                startHistoryId,
                historyTypes: ['messageAdded', 'labelAdded'],
                ...(pageToken === undefined ? {} : { pageToken }),
            });
            for (const record of page.history ?? []) {
                for (const added of record.messagesAdded ?? []) {
                    ids.add(added.message.id);
                    if (added.message.labelIds !== undefined && !arrivalSpam.has(added.message.id))
                        arrivalSpam.set(added.message.id, added.message.labelIds.includes('SPAM'));
                }
                for (const change of record.labelsAdded ?? [])
                    if (change.labelIds.includes('SPAM'))
                        spammed.add(change.message.id);
            }
            historyId = page.historyId;
            pageToken = page.nextPageToken;
        } while (pageToken !== undefined);
        // DSN-1/RZ-50: thư đã có trạng thái TRƯỚC lần xử lý này (đọc trước khi ghi trạng thái đầu) mà mang SPAM thì gỡ, kể cả khi nó cũng nằm trong `ids`
        // (hai tiến trình đọc chung một mốc, chạy lại sau lỗi, thư tới trong lúc dựng lại). Thư mới lập chỉ mục trong lần này lấy trạng thái đầu theo label lúc đó.
        const prior = await this.statesOf(hub, [...spammed].filter((id) => ids.has(id)));
        const indexed = await this.indexMessages(hub, [...ids], arrivalSpam);
        // Thư mới tới không SPAM rồi Google gắn SPAM trước khi history được xử lý: vào Inbox theo nhãn lúc tới, SPAM phải gỡ như thư đã có trạng thái.
        await this.removeLateSpam(hub, [...spammed].filter((id) => !ids.has(id) || prior.has(id) || arrivalSpam.get(id) === false));
        return { historyId, indexed };
    }
    // SPEC-3/R-06, DSN-1/RZ-50: Google gắn SPAM sau khi thư đã có trạng thái thì gỡ label SPAM qua client Gmail (CMP-05) để Gmail không tự xóa thư.
    // Trạng thái của mọi alias giữ nguyên, view không đổi. Thư chưa có trạng thái (không thuộc alias nào) giữ nguyên label.
    async removeLateSpam(hub, candidates) {
        if (candidates.length === 0)
            return;
        const withState = await this.statesOf(hub, candidates);
        const ref = { flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub.address };
        const removed = [];
        for (const id of candidates.filter((candidate) => withState.has(candidate))) {
            try {
                await this.gmail.modifyMessage(ref, id, { removeLabelIds: ['SPAM'] });
                removed.push(id);
            }
            catch (error) {
                // Thư đã bị xóa khỏi Gmail (404) thì không còn gì để gỡ.
                if (!(error instanceof gmail_mail_client_1.GmailApiError && error.status === 404))
                    throw error;
            }
        }
        // Làm mới label trong chỉ mục; dòng trạng thái đã có không bị ghi đè khi ghi trạng thái đầu.
        await this.indexMessages(hub, removed);
    }
    statesOf(hub, ids) {
        return (0, transaction_1.withTransaction)(this.pool, (tx) => this.states.messagesWithState(tx, hub.id, ids));
    }
    // Lập chỉ mục theo id thư (đồng bộ toàn hub dùng lại). Thư đã bị xóa khỏi Gmail (404) bị bỏ qua; số thư đã lập chỉ mục được trả về.
    // `arrivalSpam`: thư nào có SPAM lúc tới (nếu biết); thư không có trong map lấy trạng thái spam theo nhãn hiện tại.
    async indexMessages(hub, ids, arrivalSpam = new Map()) {
        return (await this.fetchAndStore(hub, ids, arrivalSpam)).length;
    }
    // Dựng lại chỉ mục (đồng bộ toàn hub): như indexMessages, rồi thư mang SPAM trong nhãn mới mà đã có trạng thái từ trước lần này thì gỡ SPAM
    // (SPEC-3/R-06, DSN-1/RZ-50). Thư chưa có trạng thái lấy trạng thái đầu theo nhãn hiện tại và giữ nguyên nhãn.
    async reindexMessages(hub, ids) {
        const prior = await this.statesOf(hub, ids);
        const messages = await this.fetchAndStore(hub, ids, new Map());
        await this.removeLateSpam(hub, messages.filter((message) => message.labels.includes('SPAM') && prior.has(message.id)).map((message) => message.id));
        return messages.length;
    }
    async fetchAndStore(hub, ids, arrivalSpam) {
        const ref = { flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub.address };
        const indexed = [];
        for (let start = 0; start < ids.length; start += BATCH_SIZE) {
            const items = await this.gmail.batchGetMetadata(ref, ids.slice(start, start + BATCH_SIZE), HEADERS);
            const messages = [];
            for (const item of items) {
                if ('message' in item)
                    messages.push(toIndexed(item.message));
                else if (!(item.error instanceof gmail_mail_client_1.GmailApiError && item.error.status === 404))
                    throw item.error;
            }
            await this.store(hub, messages, arrivalSpam);
            indexed.push(...messages);
        }
        return indexed;
    }
    async store(hub, messages, arrivalSpam) {
        if (messages.length === 0)
            return;
        await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            const aliases = await this.repository.aliasesOfHub(tx, hub.id);
            const owners = await this.repository.ownersOf(tx, hub.id, messages.map((message) => message.id));
            for (const message of messages) {
                await this.repository.upsertMessage(tx, hub.id, message);
                await this.states.writeInitial(tx, message.id, (0, state_writer_1.initialStates)(message, aliases, owners.get(message.id) ?? new Set(), arrivalSpam.get(message.id)));
            }
        });
    }
};
exports.HistoryProcessor = HistoryProcessor;
exports.HistoryProcessor = HistoryProcessor = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(gmail_mail_client_1.GmailMailClient)),
    __param(2, (0, common_1.Inject)(mail_index_repository_1.MailIndexRepository)),
    __param(3, (0, common_1.Inject)(state_writer_1.StateWriter)),
    __metadata("design:paramtypes", [Function, gmail_mail_client_1.GmailMailClient,
        mail_index_repository_1.MailIndexRepository,
        state_writer_1.StateWriter])
], HistoryProcessor);
// SPEC-3/R-02, DSN-1/RZ-46: mọi bản của mỗi header được tách bằng một hàm duy nhất; không so chuỗi trên header thô.
function toIndexed(message) {
    const headers = message.payload?.headers ?? [];
    const valuesOf = (name) => headers.filter((h) => h.name.trim().toLowerCase() === name).map((h) => h.value);
    const labels = message.labelIds ?? [];
    const internalDate = Number(message.internalDate);
    if (!Number.isSafeInteger(internalDate))
        throw new Error(`Gmail message ${message.id} has no valid internalDate`);
    return {
        id: message.id,
        threadId: message.threadId,
        internalDate,
        labels,
        to: (0, address_1.extractAddresses)(valuesOf('to')),
        cc: (0, address_1.extractAddresses)(valuesOf('cc')),
        deliveredTo: (0, address_1.extractAddresses)(valuesOf('delivered-to')),
        // From chỉ lưu khi hub đã gửi thư (SENT); thư đến không bao giờ mang From vào chỉ mục. CHECK của cột đòi địa chỉ đã trim.
        from: labels.includes('SENT') ? firstTrimmed((0, address_1.extractAddresses)(valuesOf('from'))) : null,
    };
}
function firstTrimmed(addresses) {
    const first = addresses[0];
    return first !== undefined && first === (0, address_1.normalizeAddress)(first) ? first : null;
}
