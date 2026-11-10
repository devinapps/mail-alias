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
exports.SlotReservationService = exports.NO_HUB_CAPACITY_CODE = exports.HUB_FULL_CODE = exports.HUB_UNAVAILABLE_CODE = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const address_lock_1 = require("./address-lock");
const hub_load_reader_1 = require("./hub-load.reader");
const hub_repository_1 = require("./hub.repository");
// Hub không dùng được (không có, disabled hoặc retiring), hub đầy kèm tải/sức chứa, không hub nào còn chỗ khi để hệ thống chọn. Đều 409.
exports.HUB_UNAVAILABLE_CODE = 'HUB_UNAVAILABLE';
exports.HUB_FULL_CODE = 'HUB_FULL';
exports.NO_HUB_CAPACITY_CODE = 'NO_HUB_CAPACITY';
// Chỗ giữ đang chạy của account khác: một lần cấp phát hoặc chuyển đang giữ chỗ cuối (SPEC-2/AC-103). `move_source` không thuộc nhóm này.
const RUNNING_KINDS = ['create', 'move_target', 'convert', 'migrate'];
// DSN-1/RZ-25 bước 2 và 3. Người gọi giữ AddressLock của địa chỉ quanh lời gọi (bước 1) và chạy các bước cấp phát sau khi trả về (bước 4).
let SlotReservationService = class SlotReservationService {
    pool;
    hubs;
    loads;
    constructor(pool, hubs, loads) {
        this.pool = pool;
        this.hubs = hubs;
        this.loads = loads;
    }
    async reserve(request) {
        const hub = request.hubId === null ? await this.pickDefaultHub() : await this.requireUsableHub(request.hubId);
        // Bước 2: đọc tải Google trước giao dịch, không gọi Google khi đang giữ khóa dòng hub (RZ-33).
        const google = await this.loads.read(hub.address);
        return (0, transaction_1.withTransaction)(this.pool, (tx) => this.reserveUnderLock(tx, hub.id, google, request));
    }
    // `allowRetiring`: gửi lại cho alias còn trên hub đang retiring (DSN-1/RZ-08: hub retiring vẫn dùng được cho alias còn trên nó).
    async requireUsableHub(hubId, allowRetiring = false) {
        const hub = (await this.hubs.listAll()).find((row) => row.id === hubId);
        if (hub === undefined || hub.state !== 'enabled' || (hub.retiring && !allowRetiring))
            throw new error_codes_1.AppError(exports.HUB_UNAVAILABLE_CODE, 409);
        return hub;
    }
    // SPEC-2/R-02, SPEC-2/R-11: ít tải nhất, hòa thì hub thêm sớm nhất (ứng viên đã sắp theo thứ tự thêm). Chỉ chọn để đọc; chỗ trống quyết định dưới khóa.
    async pickDefaultHub() {
        let best;
        for (const hub of await this.hubs.listSelectableCandidates()) {
            const google = await this.loads.read(hub.address);
            const load = google.count + (await this.hubs.countHeldSlots(hub.id, google.addresses));
            if (load < hub.capacity && (best === undefined || load < best.load))
                best = { hub, load };
        }
        if (best === undefined)
            throw new error_codes_1.AppError(exports.NO_HUB_CAPACITY_CODE, 409);
        return best.hub;
    }
    // Bước 3: giao dịch ngắn chỉ để đếm chỗ. Khóa dòng hub chờ (không NOWAIT) nên hai lần giữ chỗ trên cùng hub xếp hàng và đếm lần lượt.
    async reserveUnderLock(tx, hubId, google, request) {
        const { rows } = await (0, transaction_1.selectForUpdate)(tx, 'SELECT id, address, state, retiring, capacity, stored_load, unreachable_since FROM hub WHERE id = $1', [hubId]);
        const hub = rows[0];
        if (hub === undefined || hub.state !== 'enabled' || hub.retiring)
            throw new error_codes_1.AppError(exports.HUB_UNAVAILABLE_CODE, 409);
        const { load, running } = await this.countLoad(tx, hub, google, null);
        if (load >= hub.capacity) {
            // SPEC-2/R-04, SPEC-2/AC-103: chỗ cuối đang được một lần cấp phát hoặc chuyển giữ thì "đang xử lý"; không thì hub đầy (SPEC-2/R-11).
            if (running > 0)
                throw (0, address_lock_1.processing)();
            throw new error_codes_1.AppError(exports.HUB_FULL_CODE, 409, { load, capacity: hub.capacity });
        }
        const accountId = await request.createAccount(tx, hub.id);
        await tx.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'create')", [hub.id, accountId]);
        return { hubId: hub.id, accountId };
    }
    // SPEC-2/R-11: tải = tải Google + chỗ giữ (mọi kind, trừ `move_source` mà địa chỉ còn trong tập tải Google vừa đọc, đã đếm trong tải).
    // `own` (gửi lại, DSN-1/RZ-25 bước 3, RZ-33): chỗ giữ của chính account không tính, và địa chỉ của nó nằm trong tải Google (group dở dang) cũng không tính.
    async countLoad(tx, hub, google, own) {
        const { rows } = await tx.query(`SELECT COUNT(*) FILTER (WHERE NOT (sr.kind = 'move_source' AND a.address = ANY($2::text[])))::int AS held,
              COUNT(*) FILTER (WHERE sr.kind::text = ANY($3::text[]))::int AS running
       FROM slot_reservation sr JOIN account a ON a.id = sr.account_id
       WHERE sr.hub_id = $1 AND ($4::uuid IS NULL OR sr.account_id <> $4::uuid)`, [hub.id, [...google.addresses], RUNNING_KINDS, own?.accountId ?? null]);
        const ownInGoogle = own !== null && google.addresses.has(own.address.trim().toLowerCase()) ? 1 : 0;
        return { load: google.count - ownInGoogle + rows[0].held, running: rows[0].running };
    }
    // Gửi lại, chuyển đích, chuyển đổi, migrate: chỗ của chính account không tính vào chỗ đã dùng (SPEC-2/AC-143), nên gửi lại hai lần vẫn một dòng.
    // Người gọi giữ AddressLock quanh lời gọi, như `reserve`.
    async reserveExisting(request) {
        const hub = await this.requireUsableHub(request.hubId, request.kind === 'create');
        const google = await this.loads.read(hub.address);
        await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            const { rows } = await (0, transaction_1.selectForUpdate)(tx, 'SELECT id, address, state, retiring, capacity, stored_load, unreachable_since FROM hub WHERE id = $1', [hub.id]);
            const locked = rows[0];
            if (locked === undefined || locked.state !== 'enabled' || (locked.retiring && request.kind !== 'create'))
                throw new error_codes_1.AppError(exports.HUB_UNAVAILABLE_CODE, 409);
            const { load, running } = await this.countLoad(tx, locked, google, { accountId: request.accountId, address: request.address });
            if (load >= locked.capacity) {
                if (running > 0)
                    throw (0, address_lock_1.processing)();
                throw new error_codes_1.AppError(exports.HUB_FULL_CODE, 409, { load, capacity: locked.capacity });
            }
            await tx.query('INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, $3) ON CONFLICT (account_id, kind) DO NOTHING', [hub.id, request.accountId, request.kind]);
        });
    }
    // DSN-1/RZ-40: alias chuyển đi giữ chỗ ở hub cũ; chỗ này đã nằm trong tải của hub cũ nên không kiểm sức chứa.
    async holdMoveSource(tx, hubId, accountId) {
        await tx.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'move_source') ON CONFLICT (account_id, kind) DO NOTHING", [hubId, accountId]);
    }
    // DSN-1/RZ-25 bước 5 (a): các hàm dưới đây nhận `tx` để người gọi chạy chúng cùng giao dịch với việc đổi trạng thái account.
    // SPEC-2/X-01, X-17, X-21: setup_incomplete sang enabled hoặc disabled, tải Google đã gồm alias.
    async releaseOnCompletion(tx, accountId) {
        await tx.query("DELETE FROM slot_reservation WHERE account_id = $1 AND kind IN ('create', 'convert', 'migrate')", [accountId]);
    }
    // RZ-40: giao dịch UPDATE hub_id của lần chuyển thành công.
    async releaseMoveTarget(tx, accountId) {
        await tx.query("DELETE FROM slot_reservation WHERE account_id = $1 AND kind = 'move_target'", [accountId]);
    }
    // RZ-40: giao dịch ghi kết quả cuối của alias, sau bước chép.
    async releaseMoveSource(tx, accountId) {
        await tx.query("DELETE FROM slot_reservation WHERE account_id = $1 AND kind = 'move_source'", [accountId]);
    }
    // SPEC-2/X-19, X-20: chuyển lỗi, xóa `move_target` và đổi `move_source` thành `create` trong giao dịch đặt setup_incomplete.
    async demoteFailedMove(tx, accountId) {
        await this.releaseMoveTarget(tx, accountId);
        // Đã có sẵn dòng `create` của chính account thì `move_source` chỉ cần bỏ (khóa chính là (account_id, kind)).
        await tx.query("DELETE FROM slot_reservation sr USING slot_reservation c WHERE sr.account_id = $1 AND sr.kind = 'move_source' AND c.account_id = sr.account_id AND c.kind = 'create'", [accountId]);
        await tx.query("UPDATE slot_reservation SET kind = 'create' WHERE account_id = $1 AND kind = 'move_source'", [accountId]);
    }
    // RZ-29: xóa account, mọi chỗ giữ của account trong cùng giao dịch (khóa ngoại CASCADE là lưới an toàn).
    async releaseAll(tx, accountId) {
        await tx.query('DELETE FROM slot_reservation WHERE account_id = $1', [accountId]);
    }
};
exports.SlotReservationService = SlotReservationService;
exports.SlotReservationService = SlotReservationService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function, hub_repository_1.HubRepository,
        hub_load_reader_1.HubLoadReader])
], SlotReservationService);
