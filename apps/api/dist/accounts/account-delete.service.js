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
exports.AccountDeleteService = exports.STAGED_FILE_CLEANER = exports.CANNOT_DELETE_SELF = exports.CONFIRM_ADDRESS_CODE = void 0;
const common_1 = require("@nestjs/common");
const session_repository_1 = require("../auth/session.repository");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const google_flow_1 = require("../google/google-flow");
const address_lock_1 = require("../provisioning/address-lock");
const resource_lister_1 = require("../provisioning/cleanup/resource-lister");
const resource_remover_1 = require("../provisioning/cleanup/resource-remover");
const account_repository_1 = require("./account.repository");
const admin_guard_lock_1 = require("./admin-guard-lock");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mã lỗi do người làm đặt (DSN-1/API-37): thiếu hay sai X-Confirm-Address (400), xóa chính mình (409).
exports.CONFIRM_ADDRESS_CODE = 'CONFIRM_ADDRESS';
exports.CANNOT_DELETE_SELF = 'CANNOT_DELETE_SELF';
exports.STAGED_FILE_CLEANER = Symbol('STAGED_FILE_CLEANER');
const notFound = () => new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
// Dựng lại tài nguyên từ dòng cleanup_leftover: plain_alias và send_as lưu `<hub>/<địa chỉ>` (DM-20), hai loại còn lại lưu địa chỉ.
const resourceOf = (row) => {
    const slash = row.detail.indexOf('/');
    return slash < 0
        ? { resource: row.resource, detail: row.detail, address: row.detail }
        : { resource: row.resource, detail: row.detail, hub: row.detail.slice(0, slash), address: row.detail.slice(slash + 1) };
};
// Xóa alias và login (SPEC-2/R-08, R-09, DSN-1/API-37, RZ-29). Kiểm admin enabled cuối (PLAN-3/TK-20, khóa NOWAIT) chạy trước khi gọi Google và lại trong giao dịch ghi kết quả.
let AccountDeleteService = class AccountDeleteService {
    pool;
    addressLock;
    sessions;
    lister;
    remover;
    stagedFiles;
    constructor(pool, addressLock, sessions, lister, remover, stagedFiles) {
        this.pool = pool;
        this.addressLock = addressLock;
        this.sessions = sessions;
        this.lister = lister;
        this.remover = remover;
        this.stagedFiles = stagedFiles;
    }
    async delete(actorId, id, confirmAddress) {
        // SPEC-2/R-08: hộp thoại xác nhận nêu địa chỉ đích; thiếu header là 400 trước mọi tra cứu.
        if (confirmAddress === undefined || confirmAddress.trim() === '')
            throw new error_codes_1.AppError(exports.CONFIRM_ADDRESS_CODE, 400);
        if (!UUID.test(id))
            throw notFound();
        // SPEC-2/R-08: không xóa chính mình.
        if (id.toLowerCase() === actorId.toLowerCase())
            throw new error_codes_1.AppError(exports.CANNOT_DELETE_SELF, 409);
        const target = await this.find(id);
        if (target === undefined)
            throw notFound();
        // SPEC-2/R-08: địa chỉ xác nhận phải khớp địa chỉ đích (không phân biệt hoa thường, SPEC-1/R-01).
        if ((0, account_repository_1.normalizeAddress)(confirmAddress) !== target.address)
            throw new error_codes_1.AppError(exports.CONFIRM_ADDRESS_CODE, 400);
        // SPEC-2/R-04, DSN-1/RZ-25: khóa theo địa chỉ, bận thì 409 "đang xử lý" và không chạy gì.
        return this.addressLock.run(target.address, async () => {
            // SPEC-2/R-08, DSN-1/RZ-29: từ chối admin enabled cuối trước khi gỡ bất cứ thứ gì ở Google (khóa nhả ngay, không giữ qua lời gọi Google).
            await (0, transaction_1.withTransaction)(this.pool, (tx) => (0, admin_guard_lock_1.assertAnotherAdminEnabled)(tx, id));
            return this.run(id);
        });
    }
    async run(id) {
        // Đọc lại trong khóa: một lần xóa khác có thể đã xong khi ta chờ.
        const target = await this.find(id);
        if (target === undefined)
            throw notFound();
        const flow = google_flow_1.GOOGLE_FLOW.hub;
        let leftovers;
        if (target.state === 'cleanup_pending') {
            // SPEC-2/X-07: lần sau chỉ chạy các dòng cleanup_leftover, không hỏi lại Google về phần khác.
            const { rows } = await this.pool.query('SELECT resource, detail FROM cleanup_leftover WHERE account_id = $1 ORDER BY resource, detail', [id]);
            const listing = { resources: rows.map(resourceOf), unverified: [] };
            leftovers = await this.remover.removeAll(flow, listing);
        }
        else {
            // SPEC-2/R-09: hỏi Google cái gì đang tồn tại, không dựa vào bản ghi của app.
            const hubs = (await this.pool.query('SELECT address FROM hub ORDER BY address')).rows.map((row) => row.address);
            const listing = await this.lister.list({ flow, address: target.address, hubs, ...(target.hub_address === null ? {} : { aliasHub: target.hub_address }) });
            leftovers = await this.remover.removeAll(flow, listing);
        }
        if (leftovers.length === 0)
            return this.hardDelete(id);
        return this.markPending(id, leftovers);
    }
    // SPEC-2/R-08, DSN-1/RZ-29: mọi bước đạt thì xóa cứng; các bảng ON DELETE CASCADE đi theo dòng account.
    hardDelete(id) {
        return (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            // SPEC-2/R-08: kiểm lại dưới khóa, cùng giao dịch với DELETE (một admin khác có thể bị tắt trong lúc dọn Google).
            await (0, admin_guard_lock_1.assertAnotherAdminEnabled)(tx, id);
            await tx.query('DELETE FROM cleanup_leftover WHERE account_id = $1', [id]);
            await tx.query('DELETE FROM slot_reservation WHERE account_id = $1', [id]);
            // CMP-12: trước DELETE, xóa mọi tệp tạm của alias (khóa ngoại RESTRICT).
            await this.stagedFiles?.removeAllForAlias(id, tx);
            await tx.query('DELETE FROM account WHERE id = $1', [id]);
            return { deleted: true };
        });
    }
    // SPEC-2/X-06: một bước lỗi thì login bị chặn (state cleanup_pending), phiên kết thúc, chỗ giữ được nhả (tài nguyên còn sót đã nằm trong tải Google),
    // và phần còn sót được ghi lại. Một giao dịch nên không có lúc tài khoản bị chặn mà phiên còn sống.
    markPending(id, leftovers) {
        return (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            // Admin enabled sang cleanup_pending cũng bớt một admin enabled: cùng kiểm và khóa.
            await (0, admin_guard_lock_1.assertAnotherAdminEnabled)(tx, id);
            await tx.query("UPDATE account SET state = 'cleanup_pending' WHERE id = $1", [id]);
            await this.sessions.revokeAll(id, tx);
            await tx.query('DELETE FROM slot_reservation WHERE account_id = $1', [id]);
            // Chỉ phần còn sót được giữ: bước đã đạt ở lần chạy lại bị bỏ khỏi bảng.
            await tx.query('DELETE FROM cleanup_leftover WHERE account_id = $1', [id]);
            for (const item of leftovers) {
                await tx.query('INSERT INTO cleanup_leftover (account_id, resource, detail, last_error) VALUES ($1, $2, $3, $4)', [id, item.resource, item.detail, item.lastError]);
            }
            return { state: 'cleanup_pending', leftovers: leftovers.map((item) => ({ resource: item.resource, detail: item.detail, last_error: item.lastError })) };
        });
    }
    async find(id) {
        const { rows } = await this.pool.query('SELECT a.id, a.address, a.state, h.address AS hub_address FROM account a LEFT JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [id]);
        return rows[0];
    }
};
exports.AccountDeleteService = AccountDeleteService;
exports.AccountDeleteService = AccountDeleteService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(5, (0, common_1.Optional)()),
    __param(5, (0, common_1.Inject)(exports.STAGED_FILE_CLEANER)),
    __metadata("design:paramtypes", [Function, address_lock_1.AddressLock,
        session_repository_1.SessionRepository,
        resource_lister_1.ResourceLister,
        resource_remover_1.ResourceRemover, Object])
], AccountDeleteService);
