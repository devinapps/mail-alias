"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ownerAddresses = ownerAddresses;
exports.messageBelongsToAlias = messageBelongsToAlias;
const address_1 = require("./address");
// SPEC-3/R-01: chỉ To, Cc và Delivered-To nói thư gửi tới ai; From của thư đến không bao giờ được xét.
const RECIPIENT_HEADERS = new Set(['to', 'cc', 'delivered-to']);
// Địa chỉ đã chuẩn hóa của mọi bản của các header người nhận (SPEC-3/R-02).
function ownerAddresses(headers) {
    const values = headers.filter((h) => RECIPIENT_HEADERS.has(h.name.trim().toLowerCase())).map((h) => h.value);
    return (0, address_1.extractAddresses)(values);
}
// SPEC-3/R-02: so bằng bằng nhau sau trim và lower trên từng địa chỉ đã tách, không tìm chuỗi con trên header thô.
// Địa chỉ alias rỗng hoặc chỉ có ký tự trắng không thuộc thư nào (SPEC-3/R-03).
function messageBelongsToAlias(headers, alias) {
    const target = (0, address_1.normalizeAddress)(alias);
    if (target === '')
        return false;
    return ownerAddresses(headers).some((address) => (0, address_1.sameAddress)(address, target));
}
