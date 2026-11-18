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
exports.HubRepository = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const COLUMNS = 'id, address, state, retiring, capacity, stored_load, unreachable_since';
let HubRepository = class HubRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // DSN-1/API-38: mọi hub kể cả disabled và retiring, theo thứ tự thêm (created_at, rồi id cho ổn định).
    async listAll() {
        const { rows } = await this.pool.query(`SELECT ${COLUMNS} FROM hub ORDER BY created_at, id`);
        return rows;
    }
    // SPEC-2/R-11, DSN-1/RZ-32: ứng viên của ô chọn, hub enabled và không retiring, theo thứ tự thêm để hòa tải thì hub thêm sớm nhất đứng trước
    // (SPEC-2/R-02). Điều kiện tải nhỏ hơn sức chứa cần tải Google nên do người gọi xét sau khi đọc.
    async listSelectableCandidates() {
        const { rows } = await this.pool.query(`SELECT ${COLUMNS} FROM hub WHERE state = 'enabled' AND NOT retiring ORDER BY created_at, id`);
        return rows;
    }
    // DSN-1/RZ-25 bước 3, DSN-1/DM-18: chỗ giữ của hub, mọi kind đều là chỗ đã dùng, trừ `move_source` mà địa chỉ còn trong tập tải Google vừa đọc
    // (đã đếm trong tải Google, không cộng lần hai). `googleAddresses` là tập lowercase, cùng tài khoản được so theo address (SPEC-1/R-01).
    async countHeldSlots(hubId, googleAddresses) {
        const { rows } = await this.pool.query(`SELECT COUNT(*)::int AS held
       FROM slot_reservation sr JOIN account a ON a.id = sr.account_id
       WHERE sr.hub_id = $1 AND NOT (sr.kind = 'move_source' AND a.address = ANY($2::text[]))`, [hubId, [...googleAddresses]]);
        return rows[0].held;
    }
};
exports.HubRepository = HubRepository;
exports.HubRepository = HubRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], HubRepository);
