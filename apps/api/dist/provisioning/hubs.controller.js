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
exports.HubsController = void 0;
const common_1 = require("@nestjs/common");
const audit_action_decorator_1 = require("../audit/audit-action.decorator");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const hub_load_reader_1 = require("./hub-load.reader");
const hub_admin_service_1 = require("./hub-admin.service");
const hub_repository_1 = require("./hub.repository");
// SPEC-2/P-05, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Route chỉ đọc nên không gắn @AuditAction.
let HubsController = class HubsController {
    hubs;
    loads;
    admin;
    constructor(hubs, loads, admin) {
        this.hubs = hubs;
        this.loads = loads;
        this.admin = admin;
    }
    // DSN-1/API-40, SPEC-2/R-13, R-23: thêm hub chỉ bằng địa chỉ; audit đúng một bản ghi kể cả khi bị từ chối (target là địa chỉ).
    async add(body) {
        if (typeof body?.address !== 'string' || body.address.trim() === '')
            throw new error_codes_1.AppError('INVALID_HUB_INPUT', 400);
        return { hub: await this.admin.add(body.address) };
    }
    // DSN-1/API-41, SPEC-2/R-13, X-16: tắt hub, từ chối khi hub còn alias hoặc đã tắt.
    disable(id) {
        return this.admin.disable(id);
    }
    // DSN-1/API-42, SPEC-2/R-13, X-15: bật lại khi còn mạo danh được hộp thư, ngược lại 422 kèm lời giải thích.
    enable(id) {
        return this.admin.enable(id);
    }
    // DSN-1/API-43, SPEC-2/R-13, R-12: sức chứa 1..30; accepting_new là hub enabled, không retiring và tải (Google + chỗ giữ) nhỏ hơn sức chứa mới.
    async setCapacity(id, body) {
        const hub = await this.admin.setCapacity(id, body?.capacity);
        const google = await this.loads.read(hub.address);
        const load = google.count + (await this.hubs.countHeldSlots(hub.id, google.addresses));
        return { capacity: hub.capacity, accepting_new: hub.state === 'enabled' && !hub.retiring && load < hub.capacity };
    }
    // DSN-1/API-38, SPEC-2/R-12, R-13: tải Google đọc ngay lúc gọi và `stored_load` chỉ hiển thị, hai số riêng nhau.
    async list() {
        const rows = await this.hubs.listAll();
        const loads = await Promise.all(rows.map((row) => this.loads.read(row.address)));
        return {
            items: rows.map((row, index) => ({
                id: row.id,
                address: row.address,
                state: row.state,
                retiring: row.retiring,
                capacity: row.capacity,
                load_google: loads[index].count,
                stored_load: row.stored_load,
                unreachable_since: row.unreachable_since,
            })),
        };
    }
    // DSN-1/API-39, SPEC-2/R-11, R-02, DSN-1/RZ-32, RZ-33: chỉ hub enabled, không retiring, tải (Google + chỗ giữ) nhỏ hơn sức chứa; mặc định là hub ít tải
    // nhất, hòa thì hub đứng trước trong thứ tự thêm (ứng viên đã sắp theo created_at và `<` giữ hub đầu tiên).
    async selectable() {
        const candidates = await this.hubs.listSelectableCandidates();
        const measured = await Promise.all(candidates.map(async (hub) => {
            const google = await this.loads.read(hub.address);
            return { hub, load: google.count + (await this.hubs.countHeldSlots(hub.id, google.addresses)) };
        }));
        const open = measured.filter(({ hub, load }) => load < hub.capacity);
        let best;
        for (const entry of open)
            if (best === undefined || entry.load < best.load)
                best = entry;
        return {
            items: open.map(({ hub, load }) => ({ id: hub.id, address: hub.address, load, capacity: hub.capacity })),
            default_hub_id: best?.hub.id ?? null,
        };
    }
};
exports.HubsController = HubsController;
__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(201),
    (0, audit_action_decorator_1.AuditAction)('hub_add', { target: (request) => (typeof request.body?.address === 'string' ? request.body.address : undefined) }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], HubsController.prototype, "add", null);
__decorate([
    (0, common_1.Post)(':id/disable'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('hub_disable'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], HubsController.prototype, "disable", null);
__decorate([
    (0, common_1.Post)(':id/enable'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('hub_enable'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], HubsController.prototype, "enable", null);
__decorate([
    (0, common_1.Patch)(':id/capacity'),
    (0, audit_action_decorator_1.AuditAction)('hub_capacity'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], HubsController.prototype, "setCapacity", null);
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], HubsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)('selectable'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], HubsController.prototype, "selectable", null);
exports.HubsController = HubsController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/hubs'),
    __metadata("design:paramtypes", [hub_repository_1.HubRepository,
        hub_load_reader_1.HubLoadReader,
        hub_admin_service_1.HubAdminService])
], HubsController);
