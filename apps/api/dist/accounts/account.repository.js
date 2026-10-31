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
exports.AccountRepository = exports.normalizeAddress = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// Danh sách cột của DTO; SELECT không bao giờ dùng `*` để password_hash không lọt vào DTO.
const ACCOUNT_COLUMNS = 'id, address, display_name, role, state, password_version, must_change_password, hub_id, migrated_disabled, disabled_before_move';
// DSN-1/RZ-01: địa chỉ so khớp trên giá trị trim().toLowerCase().
const normalizeAddress = (address) => address.trim().toLowerCase();
exports.normalizeAddress = normalizeAddress;
// SPEC-1/R-03: ánh xạ whitelist từ dòng ra DTO.
const toAccount = (row) => ({
    id: row.id,
    address: row.address,
    displayName: row.display_name,
    role: row.role,
    state: row.state,
    passwordVersion: row.password_version,
    mustChangePassword: row.must_change_password,
    hubId: row.hub_id,
    migratedDisabled: row.migrated_disabled,
    disabledBeforeMove: row.disabled_before_move,
});
let AccountRepository = class AccountRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async findByAddress(address) {
        const { rows } = await this.pool.query(`SELECT ${ACCOUNT_COLUMNS} FROM account WHERE address = $1`, [
            (0, exports.normalizeAddress)(address),
        ]);
        return rows[0] ? toAccount(rows[0]) : null;
    }
    async findById(id) {
        const { rows } = await this.pool.query(`SELECT ${ACCOUNT_COLUMNS} FROM account WHERE id = $1`, [id]);
        return rows[0] ? toAccount(rows[0]) : null;
    }
    // DSN-1/RZ-18: mỗi kiểu cập nhật là một câu UPDATE riêng với danh sách cột cố định; không có hàm cập nhật cả thực thể. Mật khẩu: password_hash,
    // password_version, must_change_password (setPassword); vai trò: role (setRole); tắt hoặc bật: state, migrated_disabled, disabled_before_move
    // (setState, hai cờ để null thì giữ nguyên); hub: hub_id (setHub); tên hiển thị: display_name (setDisplayName). Không hàm nào tự kết thúc phiên:
    // người gọi gọi SessionService.endAll trong cùng giao dịch khi RZ-10 đòi (mọi kiểu trừ tên hiển thị).
    async setState(tx, id, state, flags = {}) {
        await tx.query(`UPDATE account SET state = $2, migrated_disabled = COALESCE($3, migrated_disabled), disabled_before_move = COALESCE($4, disabled_before_move) WHERE id = $1`, [id, state, flags.migratedDisabled ?? null, flags.disabledBeforeMove ?? null]);
    }
    async setHub(tx, id, hubId) {
        await tx.query('UPDATE account SET hub_id = $2 WHERE id = $1', [id, hubId]);
    }
    async setDisplayName(tx, id, displayName) {
        await tx.query('UPDATE account SET display_name = $2 WHERE id = $1', [id, displayName]);
    }
    // SPEC-1/R-18: đổi vai trò chỉ đổi cột role (hub, địa chỉ, trạng thái giữ nguyên).
    async setRole(tx, id, role) {
        await tx.query('UPDATE account SET role = $2 WHERE id = $1', [id, role]);
    }
    async findCredentialsById(id) {
        const { rows } = await this.pool.query(`SELECT ${ACCOUNT_COLUMNS}, password_hash FROM account WHERE id = $1`, [id]);
        return rows[0] ? { account: toAccount(rows[0]), passwordHash: rows[0].password_hash } : null;
    }
    async findCredentialsByAddress(address) {
        const { rows } = await this.pool.query(`SELECT ${ACCOUNT_COLUMNS}, password_hash FROM account WHERE address = $1`, [(0, exports.normalizeAddress)(address)]);
        return rows[0] ? { account: toAccount(rows[0]), passwordHash: rows[0].password_hash } : null;
    }
    // password_version bắt đầu từ 1 (DSN-1/DM-05).
    async insert(input) {
        const { rows } = await this.pool.query(`INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $7)
       RETURNING ${ACCOUNT_COLUMNS}`, [
            (0, exports.normalizeAddress)(input.address),
            input.displayName,
            input.role,
            input.state,
            input.passwordHash,
            input.mustChangePassword ?? false,
            input.hubId ?? null,
        ]);
        return toAccount(rows[0]);
    }
    // DSN-1/RZ-21: khóa dòng và đọc lại password_version (và state) ngay trước khi mở phiên; null khi tài khoản không còn.
    async lockForLogin(tx, id) {
        const { rows } = await tx.query('SELECT password_version, state FROM account WHERE id = $1 FOR UPDATE', [id]);
        return rows[0] ? { passwordVersion: rows[0].password_version, state: rows[0].state } : null;
    }
    // DSN-1/RZ-20: băm lại cùng mật khẩu theo tham số hiện tại; chỉ đổi password_hash, không tăng password_version (mật khẩu không đổi).
    async rehash(tx, id, passwordHash) {
        await tx.query('UPDATE account SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
    }
    // DSN-1/DM-05: chỉ đổi password_hash, password_version (tăng 1) và must_change_password; false khi không có id.
    // `tx` bắt buộc và đứng đầu như mọi hàm set*: đổi mật khẩu phải cùng giao dịch với SessionService.endAll (DSN-1/RZ-10).
    async setPassword(tx, id, passwordHash, mustChangePassword) {
        const result = await tx.query(`UPDATE account
       SET password_hash = $2, password_version = password_version + 1, must_change_password = $3
       WHERE id = $1`, [id, passwordHash, mustChangePassword]);
        return result.rowCount === 1;
    }
};
exports.AccountRepository = AccountRepository;
exports.AccountRepository = AccountRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], AccountRepository);
