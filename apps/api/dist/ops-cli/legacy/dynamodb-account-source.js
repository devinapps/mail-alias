"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DynamoAccountSource = void 0;
const text = (value) => (typeof value === 'string' ? value : '');
// Hình dạng bản ghi theo mã app cũ (lambda/storage.js `writeAlias`, lambda/index.js): khóa `alias_email`, `display_name`,
// `password_hash`, `hub_account` (địa chỉ hub, có thể vắng) và `is_admin` (chỉ `=== true` mới là admin). App cũ không có
// trạng thái tắt và không có cờ phải đổi mật khẩu, nên mọi tài khoản chuyển sang là `enabled` và `mustChangePassword = false`.
// SPEC-1/R-20: băm lấy nguyên văn; băm vắng thành chuỗi rỗng để `hash-format-report` và bước chuẩn bị nhìn thấy.
class DynamoAccountSource {
    scanner;
    table;
    constructor(scanner, table) {
        this.scanner = scanner;
        this.table = table;
    }
    async list() {
        const items = await this.scanner.scan(this.table);
        return items.map((item) => {
            const address = text(item.alias_email);
            if (address === '')
                throw new Error('Bản ghi aliases không có alias_email');
            const hub = text(item.hub_account);
            return {
                address,
                displayName: text(item.display_name),
                role: item.is_admin === true ? 'admin' : 'alias',
                state: 'enabled',
                passwordHash: text(item.password_hash),
                mustChangePassword: false,
                hubAddress: hub === '' ? null : hub,
            };
        });
    }
}
exports.DynamoAccountSource = DynamoAccountSource;
