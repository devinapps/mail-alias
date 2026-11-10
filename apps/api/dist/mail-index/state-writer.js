"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StateWriter = void 0;
exports.initialStates = initialStates;
const common_1 = require("@nestjs/common");
const address_1 = require("./address");
// SPEC-3/R-01, DSN-1/RZ-45: alias nào có thư này và trạng thái đầu của nó (SPEC-3/R-06, DSN-1/RZ-50).
// `owned` là các alias có dòng message_ownership cho thư. `spamAtArrival` là có SPAM lúc thư tới (nhãn trong record messagesAdded),
// không nêu thì dùng nhãn hiện tại của thư. Hàm thuần, không đọc DB hay Gmail.
function initialStates(message, aliases, owned, spamAtArrival = message.labels.includes('SPAM')) {
    const states = [];
    const hasSent = message.labels.includes('SENT');
    const hasSpam = spamAtArrival;
    for (const alias of aliases) {
        const target = (0, address_1.normalizeAddress)(alias.address);
        if (target === '')
            continue;
        // SPEC-3/R-01: hub đã gửi (label SENT) với alias là From; From của thư đến không bao giờ được xét.
        const sentByAlias = hasSent && message.from !== null && (0, address_1.sameAddress)(message.from, target);
        // SPEC-3/R-01, SPEC-3/R-02: To, Cc, Delivered-To so từng địa chỉ đã tách, hoặc có bản ghi sở hữu.
        const received = owned.has(alias.id) ||
            [message.to, message.cc, message.deliveredTo].some((list) => list.some((address) => (0, address_1.sameAddress)(address, target)));
        if (!sentByAlias && !received)
            continue;
        states.push({
            aliasId: alias.id,
            // SPEC-3/R-06: chưa đọc với alias nhận, đã đọc với alias tự gửi; spam chỉ khi Google gắn SPAM lúc thư tới.
            read: sentByAlias,
            sentByAlias,
            view: !sentByAlias && hasSpam ? 'spam' : 'active',
            // DSN-1/DM-30: thời điểm vào view là thời điểm hub nhận thư.
            enteredViewAt: new Date(message.internalDate),
        });
    }
    return states;
}
// DSN-1/RZ-50: ghi trạng thái đầu. Dòng đã có thì giữ nguyên (không đổi đọc hay view của thư đã có trạng thái).
let StateWriter = class StateWriter {
    // DSN-1/RZ-50: id thư (trong số `messageIds`) đã có trạng thái của ít nhất một alias của hub, mọi view kể cả purged.
    // Chỉ đọc: SPAM đến muộn không bao giờ đổi một dòng trạng thái nào.
    async messagesWithState(tx, hubId, messageIds) {
        if (messageIds.length === 0)
            return new Set();
        const { rows } = await tx.query(`SELECT DISTINCT s.gmail_message_id
         FROM alias_message_state s JOIN account a ON a.id = s.alias_id
        WHERE a.hub_id = $1 AND s.gmail_message_id = ANY($2::text[])`, [hubId, messageIds]);
        return new Set(rows.map((row) => row.gmail_message_id));
    }
    async writeInitial(tx, messageId, states) {
        if (states.length === 0)
            return;
        await tx.query(`INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       SELECT s.alias_id, $1, s.read, s.sent_by_alias, s.view::message_view, s.entered_view_at
         FROM unnest($2::uuid[], $3::boolean[], $4::boolean[], $5::text[], $6::timestamptz[])
              AS s(alias_id, read, sent_by_alias, view, entered_view_at)
       ON CONFLICT (alias_id, gmail_message_id) DO NOTHING`, [
            messageId,
            states.map((state) => state.aliasId),
            states.map((state) => state.read),
            states.map((state) => state.sentByAlias),
            states.map((state) => state.view),
            states.map((state) => state.enteredViewAt),
        ]);
    }
};
exports.StateWriter = StateWriter;
exports.StateWriter = StateWriter = __decorate([
    (0, common_1.Injectable)()
], StateWriter);
