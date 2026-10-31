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
exports.DbModule = exports.PG_POOL = void 0;
const common_1 = require("@nestjs/common");
const pool_1 = require("./pool");
exports.PG_POOL = Symbol('PG_POOL');
// Một pool cho cả tiến trình (DSN-1/CMP-15), chuỗi kết nối lấy từ DATABASE_URL, đóng khi ứng dụng tắt.
let DbModule = class DbModule {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async onApplicationShutdown() {
        await this.pool.end();
    }
};
exports.DbModule = DbModule;
exports.DbModule = DbModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        providers: [{ provide: exports.PG_POOL, useFactory: () => (0, pool_1.createPoolFromEnv)(process.env) }],
        exports: [exports.PG_POOL],
    }),
    __param(0, (0, common_1.Inject)(exports.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], DbModule);
