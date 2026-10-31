"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REFERENCE_ID_PATTERN = void 0;
exports.generateReferenceId = generateReferenceId;
const node_crypto_1 = require("node:crypto");
// SPEC-4/R-17: người dùng đọc ID này cho vận hành, nên ngắn, chỉ gồm chữ số và A-F, và không đoán được.
exports.REFERENCE_ID_PATTERN = /^[0-9A-F]{16}$/;
function generateReferenceId() {
    return (0, node_crypto_1.randomBytes)(8).toString('hex').toUpperCase();
}
