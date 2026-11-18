"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageOwnershipRepository = void 0;
const address_1 = require("../mail-index/address");
// DSN-1/DM-35: bản ghi sở hữu của thư. Mọi hàm chạy trong giao dịch của bên gọi.
exports.MessageOwnershipRepository = {
    // SPEC-3/R-12, DSN-1/RZ-56: mọi alias cùng hub có trong người nhận (To, Cc, Bcc) được ghi (same_hub_send), kể cả khi địa chỉ Bcc không có ở header nào.
    // Chạy lại không lỗi (ON CONFLICT DO NOTHING). Trả id các alias được ghi.
    async recordSameHubSend(client, hubId, messageId, recipients) {
        const targets = recipients.map(address_1.normalizeAddress).filter((address) => address !== '');
        const { rows } = await client.query("SELECT id, address FROM account WHERE hub_id = $1 AND role = 'alias'", [hubId]);
        const aliasIds = rows.filter((row) => targets.some((target) => (0, address_1.sameAddress)(target, (0, address_1.normalizeAddress)(row.address)))).map((row) => row.id);
        if (aliasIds.length === 0)
            return [];
        await client.query("INSERT INTO message_ownership (alias_id, gmail_message_id, source) SELECT unnest($1::uuid[]), $2, 'same_hub_send' ON CONFLICT DO NOTHING", [aliasIds, messageId]);
        // Chỉ mục hợp nhất với bản ghi: push của Gmail có thể đã lập chỉ mục thư trước khi bản ghi này COMMIT (lúc đó alias Bcc chưa có trạng thái).
        // Thư đã có trong chỉ mục thì dựng trạng thái đầu của alias nhận (chưa đọc, view active, thời điểm vào view là internalDate); dòng đã có giữ nguyên.
        await client.query(`INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       SELECT o.alias_id, m.id, false, false, 'active', to_timestamp(m.internal_date / 1000.0)
         FROM unnest($1::uuid[]) AS o(alias_id)
         JOIN message_index m ON m.hub_id = $2 AND m.id = $3
       ON CONFLICT (alias_id, gmail_message_id) DO NOTHING`, [aliasIds, hubId, messageId]);
        return aliasIds;
    },
};
