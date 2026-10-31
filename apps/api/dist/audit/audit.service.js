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
exports.AuditService = exports.AuditAppendError = exports.AUDIT_ACTIONS = exports.AUDIT_DB_ROLES = void 0;
const node_net_1 = require("node:net");
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// Tên hai role DB của DSN-1/DM-12 (SPEC-1/R-19): chỗ DUY NHẤT trong mã TypeScript. Migration 0004 là SQL tĩnh nên ghi
// cùng hai tên (test kiểm khớp). Chọn ở PLAN-1/TK-18; runbook TK-47 tạo hai role NOLOGIN trước lần migrate đầu rồi cấp
// LOGIN và đặt mật khẩu từ SSM (DSN-1/DEC-23).
exports.AUDIT_DB_ROLES = {
    // role của api: chỉ INSERT và SELECT trên audit_entry
    api: 'mailalias_api',
    // role của job dọn audit: chỉ DELETE (kèm SELECT để đọc điều kiện theo cột at)
    cleanup: 'mailalias_audit_cleanup',
};
// DSN-1/DM-47: loại sự kiện SPEC-4 thêm vào bảng audit chung. Các loại của SPEC-1 do task của PLAN-2 đặt tên.
exports.AUDIT_ACTIONS = {
    featureSwitchChanged: 'feature_switch_changed',
    inviteProofSwitchChanged: 'invite_proof_switch_changed',
    backupRestored: 'backup_restored',
};
// Giới hạn do kỹ sư chọn (spec không nêu): đủ rộng cho địa chỉ đã chuẩn hóa và tên công tắc, đủ hẹp để chặn dữ liệu lạc vào audit.
const MAX_ACTOR_TARGET_LENGTH = 512;
const MAX_ACTION_RESULT_LENGTH = 64;
const ALLOWED_FIELDS = new Set(['actor', 'target', 'sourceIp', 'action', 'result']);
// Lỗi ghi audit: chỉ mang SQLSTATE (nếu có), không mang thông điệp, chi tiết, giá trị bản ghi hay lỗi gốc của DB
// (lỗi của pg có thể chứa dòng vi phạm hay chuỗi kết nối).
class AuditAppendError extends Error {
    code;
    constructor(message, code) {
        super(message);
        this.name = 'AuditAppendError';
        if (code !== undefined)
            this.code = code;
    }
}
exports.AuditAppendError = AuditAppendError;
function requireText(entry, field, maxLength) {
    const value = entry[field];
    if (typeof value !== 'string' || value.trim() === '' || value.length > maxLength) {
        throw new AuditAppendError(`Bản ghi audit không hợp lệ: ${field}`);
    }
    return value;
}
function validate(input) {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
        throw new AuditAppendError('Bản ghi audit không hợp lệ');
    }
    const entry = input;
    // Chỉ nêu tên trường lạ, không nêu giá trị (có thể là mật khẩu).
    const extra = Object.keys(entry).find((key) => !ALLOWED_FIELDS.has(key));
    if (extra !== undefined)
        throw new AuditAppendError(`Bản ghi audit không hợp lệ: trường không được phép ${extra}`);
    const sourceIp = entry.sourceIp ?? null;
    if (sourceIp !== null && (typeof sourceIp !== 'string' || sourceIp.includes('%') || (0, node_net_1.isIP)(sourceIp) === 0)) {
        throw new AuditAppendError('Bản ghi audit không hợp lệ: sourceIp');
    }
    return {
        actor: requireText(entry, 'actor', MAX_ACTOR_TARGET_LENGTH),
        target: requireText(entry, 'target', MAX_ACTOR_TARGET_LENGTH),
        sourceIp,
        action: requireText(entry, 'action', MAX_ACTION_RESULT_LENGTH),
        result: requireText(entry, 'result', MAX_ACTION_RESULT_LENGTH),
    };
}
// DSN-1/CMP-11: bản ghi audit chỉ thêm.
let AuditService = class AuditService {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // SPEC-1/R-19, DSN-1/RZ-19: đúng một câu INSERT, tham số hóa hoàn toàn (không nối chuỗi SQL), không SELECT, UPDATE hay
    // DELETE; role DB của api cũng không có quyền UPDATE và DELETE. `at` do DB đặt (now()). Truyền `tx` của withTransaction
    // để bản ghi cùng giao dịch với việc được ghi lại (rollback thì bản ghi mất theo); không truyền thì dùng pool.
    // Người gọi gọi đúng một lần cho mỗi sự kiện.
    async append(entry, tx) {
        const { actor, target, sourceIp, action, result } = validate(entry);
        const runner = tx ?? this.pool;
        try {
            await runner.query('INSERT INTO audit_entry (actor, target, source_ip, action, result) VALUES ($1, $2, $3, $4, $5)', [actor, target, sourceIp, action, result]);
        }
        catch (error) {
            const code = typeof error === 'object' && error !== null ? error.code : undefined;
            throw new AuditAppendError('Không ghi được bản ghi audit', typeof code === 'string' ? code : undefined);
        }
    }
};
exports.AuditService = AuditService;
exports.AuditService = AuditService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Object])
], AuditService);
