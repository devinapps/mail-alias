"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MailIndexRepository = void 0;
const common_1 = require("@nestjs/common");
// DSN-1/CMP-07, DSN-1/DM-35: truy vấn của chỉ mục metadata. Mọi hàm chạy trong giao dịch của người gọi.
let MailIndexRepository = class MailIndexRepository {
    // Alias của hub; địa chỉ trả về nguyên văn từ DB, người gọi chuẩn hóa trước khi so.
    async aliasesOfHub(tx, hubId) {
        const { rows } = await tx.query("SELECT id, address FROM account WHERE hub_id = $1 AND role = 'alias'", [hubId]);
        return rows;
    }
    // SPEC-3/R-01: alias của hub có bản ghi sở hữu, theo id thư.
    async ownersOf(tx, hubId, messageIds) {
        const { rows } = await tx.query(`SELECT DISTINCT o.gmail_message_id, o.alias_id
         FROM message_ownership o JOIN account a ON a.id = o.alias_id
        WHERE a.hub_id = $1 AND o.gmail_message_id = ANY($2::text[])`, [hubId, messageIds]);
        const owners = new Map();
        for (const row of rows) {
            const set = owners.get(row.gmail_message_id) ?? new Set();
            set.add(row.alias_id);
            owners.set(row.gmail_message_id, set);
        }
        return owners;
    }
    // Lập chỉ mục lại cùng một thư chỉ làm mới label và địa chỉ (DSN-1/RSK-02).
    async upsertMessage(tx, hubId, message) {
        await tx.query(`INSERT INTO message_index (hub_id, id, thread_id, internal_date, to_addresses, cc_addresses, delivered_to, from_address, labels)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (hub_id, id) DO UPDATE SET
         thread_id = EXCLUDED.thread_id, internal_date = EXCLUDED.internal_date, to_addresses = EXCLUDED.to_addresses,
         cc_addresses = EXCLUDED.cc_addresses, delivered_to = EXCLUDED.delivered_to, from_address = EXCLUDED.from_address,
         labels = EXCLUDED.labels`, [
            hubId,
            message.id,
            message.threadId,
            message.internalDate,
            message.to,
            message.cc,
            message.deliveredTo,
            message.from,
            message.labels,
        ]);
    }
};
exports.MailIndexRepository = MailIndexRepository;
exports.MailIndexRepository = MailIndexRepository = __decorate([
    (0, common_1.Injectable)()
], MailIndexRepository);
