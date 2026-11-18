"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AliasProvisioningService = void 0;
const error_codes_1 = require("../common/errors/error-codes");
const transaction_1 = require("../db/transaction");
const google_flow_1 = require("../google/google-flow");
const read_back_1 = require("../google/read-back");
const admin_login_service_1 = require("../accounts/admin-login.service");
const UNIQUE_VIOLATION = '23505';
// Tạo alias một thao tác (DSN-1/RZ-25): khóa theo địa chỉ, kiểm directory, giữ chỗ và INSERT account setup_incomplete trong cùng giao dịch, rồi bốn bước
// cấp phát, hai thư thử ready và nhả chỗ giữ. Đầu vào đã qua CreateAccountValidator (SPEC-2/R-02). Audit do @AuditAction của controller ghi (SPEC-2/R-23).
// Lớp này không dùng decorator DI: AccountsModule dựng nó bằng factory chỉ khi module Google và WorkspacePreparer có mặt, nên thiếu thì route trả 501.
class AliasProvisioningService {
    deps;
    clock;
    constructor(deps) {
        this.deps = deps;
        this.clock = deps.clock ?? read_back_1.systemClock;
    }
    async createAlias(input) {
        // SPEC-2/R-04, DSN-1/RZ-25 bước 1: khóa theo địa chỉ bọc quanh cả giữ chỗ lẫn cấp phát; bận thì 409 PROCESSING và không chạy gì.
        return this.deps.addressLock.run(input.address, () => this.run(input));
    }
    async run(input) {
        // SPEC-2/R-03: kiểm directory TRƯỚC khi ghi bất cứ gì; không truyền `resend` (ngoại lệ đó chỉ của lần gửi lại, TK-16).
        await this.deps.conflicts.assertAddressFree(google_flow_1.GOOGLE_FLOW.hub, { address: input.address });
        const passwordHash = await this.deps.hasher.hash(input.password);
        // DSN-1/RZ-25 bước 2 và 3: đọc tải Google rồi giao dịch ngắn đếm chỗ; INSERT account setup_incomplete cùng giao dịch với chỗ giữ.
        const reservation = await this.reserve(input, passwordHash);
        const hub = (await this.deps.hubs.listAll()).find((row) => row.id === reservation.hubId);
        if (hub === undefined)
            throw new error_codes_1.AppError('HUB_UNAVAILABLE', 409);
        // DSN-1/RZ-25 bước 4 và 5: bước cấp phát theo thứ tự, rồi hai thư thử; bước lỗi thì giữ setup_incomplete và chỗ giữ (SPEC-2/X-10).
        const base = { accountId: reservation.accountId, flow: google_flow_1.GOOGLE_FLOW.hub, address: input.address, hubAddress: hub.address, clock: this.clock };
        const provisioned = await this.deps.executor.run(base);
        let state = 'setup_incomplete';
        if (provisioned.failedStep === undefined) {
            const ready = await this.deps.ready.check(base);
            state = ready.state;
            // SPEC-2/X-01: ready thì tải Google đã gồm alias, nhả chỗ `create`.
            if (ready.ready)
                await (0, transaction_1.withTransaction)(this.deps.pool, (tx) => this.deps.slots.releaseOnCompletion(tx, reservation.accountId));
        }
        const steps = (await this.deps.stepRepository.list(reservation.accountId)).map((row) => ({
            step: row.step,
            status: row.status,
            error: row.error_text,
            first_call_at: row.first_call_at,
        }));
        return { account_id: reservation.accountId, state, steps };
    }
    async reserve(input, passwordHash) {
        try {
            return await this.deps.slots.reserve({
                address: input.address,
                hubId: input.hubId,
                createAccount: async (tx, hubId) => {
                    const { rows } = await tx.query(`INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
             VALUES ($1, $2, 'alias', 'setup_incomplete', $3, 1, false, $4) RETURNING id`, [input.address, input.displayName, passwordHash, hubId]);
                    return rows[0].id;
                },
            });
        }
        catch (error) {
            // Địa chỉ đã có dòng account trong app (kể cả khi directory trống): cùng mã 409 với tạo login admin.
            if (typeof error === 'object' && error !== null && error.code === UNIQUE_VIOLATION)
                throw new error_codes_1.AppError(admin_login_service_1.ACCOUNT_ADDRESS_EXISTS, 409);
            throw error;
        }
    }
}
exports.AliasProvisioningService = AliasProvisioningService;
