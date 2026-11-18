"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.METADATA_HEADERS = exports.RECIPIENT_LIMIT = exports.SELF_NAME = exports.SENDER_LIMIT = void 0;
exports.displayName = displayName;
exports.buildThreadRow = buildThreadRow;
exports.rowForView = rowForView;
const address_1 = require("../mail-index/address");
// SPEC-3/R-07: mỗi dòng hiện tối đa ba tên người gửi rồi "+N"; chính alias hiện là "tôi".
exports.SENDER_LIMIT = 3;
exports.SELF_NAME = 'tôi';
// SPEC-3/R-08: dòng Sent hiện ba người nhận To rồi "+N".
exports.RECIPIENT_LIMIT = 3;
// DSN-1/RZ-51: metadataHeaders của lệnh batch. "To" cho dòng Sent (DSN-1/RZ-52); Cc và Bcc không bao giờ được xin.
exports.METADATA_HEADERS = ['Subject', 'From', 'To'];
const headerValue = (message, name) => message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? '';
// Thư có thể có nhiều header To; địa chỉ tách bằng parseAddressList và đã chuẩn hóa (SPEC-3/R-02).
const toAddresses = (message) => (0, address_1.extractAddresses)((message.payload?.headers ?? []).filter((header) => header.name.toLowerCase() === 'to').map((header) => header.value));
// Phần tên hiển thị của một header From: chuỗi trong ngoặc kép (bỏ quoted-pair) hoặc phần trước "<"; rỗng nếu không có.
function displayName(from) {
    const text = from.trim();
    if (text.startsWith('"')) {
        let name = '';
        for (let i = 1; i < text.length; i += 1) {
            const ch = text.charAt(i);
            if (ch === '\\' && i + 1 < text.length) {
                i += 1;
                name += text.charAt(i);
            }
            else if (ch === '"') {
                return name.trim();
            }
            else {
                name += ch;
            }
        }
        return '';
    }
    const angle = text.indexOf('<');
    return angle > 0 ? text.slice(0, angle).trim() : '';
}
// `alias` đã normalizeAddress; sameAddress không trim nên địa chỉ phải được tách bằng parseAddressList trước khi so (SPEC-3/R-02).
function participantOf(message, alias) {
    const from = headerValue(message, 'From');
    const address = (0, address_1.parseAddressList)(from)[0];
    if (address === undefined)
        return { key: `raw:${from.trim()}`, name: from.trim(), isSelf: false };
    const isSelf = (0, address_1.sameAddress)(address, alias);
    return { key: address, name: isSelf ? exports.SELF_NAME : displayName(from) || address, isSelf };
}
// Dựng một dòng từ dòng chỉ mục (số thư, chưa đọc, thời điểm) và metadata Gmail của các thư trong view; `sentReplies` là thư alias
// đã gửi trong hội thoại. Người gửi xếp từ thư cũ tới mới, mỗi người một lần.
function buildThreadRow(index, fetched, sentReplies, alias) {
    const timeline = [];
    for (const id of index.messageIds) {
        const message = fetched.get(id);
        if (message)
            timeline.push({ id, internalDate: Number(message.internalDate ?? 0), participant: participantOf(message, alias), to: toAddresses(message) });
    }
    for (const reply of sentReplies) {
        timeline.push({ id: reply.id, internalDate: reply.internalDate, participant: { key: alias, name: exports.SELF_NAME, isSelf: true }, to: [] });
    }
    timeline.sort((left, right) => left.internalDate - right.internalDate || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    const seen = new Map();
    for (const { participant } of timeline)
        if (!seen.has(participant.key))
            seen.set(participant.key, participant);
    const people = [...seen.values()];
    // SPEC-3/R-08: người nhận To xếp từ thư cũ tới mới, mỗi người một lần.
    const recipients = [...new Set(timeline.flatMap(({ to }) => to))];
    const latest = fetched.get(index.messageIds[0] ?? '');
    return {
        threadId: index.threadId,
        internalDate: index.internalDate,
        subject: latest ? headerValue(latest, 'Subject') : '',
        snippet: latest?.snippet ?? '',
        senders: people.slice(0, exports.SENDER_LIMIT).map(({ name, isSelf }) => ({ name, isSelf })),
        moreSenders: Math.max(0, people.length - exports.SENDER_LIMIT),
        messageCount: index.messageIds.length,
        unread: index.unread,
        recipients: recipients.slice(0, exports.RECIPIENT_LIMIT),
        moreRecipients: Math.max(0, recipients.length - exports.RECIPIENT_LIMIT),
    };
}
// Hình dạng dòng theo view. SPEC-3/R-08, DSN-1/RZ-52: Sent hiện "To:" thay cho người gửi và không bao giờ có dấu chưa đọc; các view khác
// không trả người nhận (header To chỉ dùng cho Sent).
function rowForView(row, view) {
    const { recipients, moreRecipients, ...rest } = row;
    if (view !== 'sent')
        return rest;
    return { ...rest, senders: [], moreSenders: 0, unread: false, recipients: recipients ?? [], moreRecipients: moreRecipients ?? 0 };
}
