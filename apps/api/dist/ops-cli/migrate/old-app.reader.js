"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DynamoOldAppReader = void 0;
const text = (value) => (typeof value === 'string' ? value : '');
const LEFTOVERS = ['group', 'plain_alias', 'send_as'];
// Bản ghi theo mã app cũ như `DynamoAccountSource` (alias_email, display_name, password_hash, hub_account, is_admin). Tên hai thuộc tính trạng thái
// (`disabled`, `cleanup_pending` kèm `cleanup_leftover`) là GIẢ ĐỊNH chờ owner cấp cấu trúc dòng thật (PLAN-3/TK-38). Hub lấy từ các `hub_account`
// khác nhau của alias; chưa biết app cũ có bảng hub riêng, nên hub cũ không còn alias nào sẽ không được chuyển.
class DynamoOldAppReader {
    scanner;
    table;
    constructor(scanner, table) {
        this.scanner = scanner;
        this.table = table;
    }
    async read() {
        const items = await this.scanner.scan(this.table);
        const hubs = new Set();
        const aliases = items.map((item) => {
            const address = text(item.alias_email);
            if (address === '')
                throw new Error('Bản ghi aliases không có alias_email');
            const hub = text(item.hub_account);
            if (hub !== '')
                hubs.add(hub);
            const leftovers = Array.isArray(item.cleanup_leftover)
                ? item.cleanup_leftover.filter((entry) => typeof entry === 'string' && LEFTOVERS.includes(entry))
                : [];
            return {
                address,
                displayName: text(item.display_name),
                role: item.is_admin === true ? 'admin' : 'alias',
                passwordHash: text(item.password_hash),
                hubAddress: hub === '' ? null : hub,
                state: item.cleanup_pending === true ? 'cleanup_pending' : item.disabled === true ? 'disabled' : 'enabled',
                leftovers,
            };
        });
        return { hubs: [...hubs].map((address) => ({ address, state: 'enabled' })), aliases };
    }
}
exports.DynamoOldAppReader = DynamoOldAppReader;
