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
exports.HealthController = exports.DEFAULT_DB_TIMEOUT_MS = exports.HEALTH_LOGGER = exports.HEALTH_DB_TIMEOUT_MS = exports.RELEASE_VERSION = void 0;
const common_1 = require("@nestjs/common");
const public_decorator_1 = require("../auth/public.decorator");
const reference_id_1 = require("../common/errors/reference-id");
const db_module_1 = require("../db/db.module");
exports.RELEASE_VERSION = Symbol('RELEASE_VERSION');
exports.HEALTH_DB_TIMEOUT_MS = Symbol('HEALTH_DB_TIMEOUT_MS');
exports.HEALTH_LOGGER = Symbol('HEALTH_LOGGER');
// Giá trị mặc định BẢO THỦ do kỹ sư chọn, không lấy từ spec nào: monitor gọi mỗi phút nên DB không đáp trong 2 giây là "không kết nối được".
exports.DEFAULT_DB_TIMEOUT_MS = 2_000;
class DbTimeout extends Error {
}
// DSN-1/API-90: thân chỉ có {status, version}; 503 chỉ có {status:"unavailable"}.
// SPEC-1/R-06: endpoint nằm trong danh sách công khai (auth/public-routes.reviewed.ts) nên không cần phiên.
let HealthController = class HealthController {
    pool;
    version;
    dbTimeoutMs;
    logger;
    constructor(pool, version, dbTimeoutMs, logger) {
        this.pool = pool;
        this.version = version;
        this.dbTimeoutMs = dbTimeoutMs;
        this.logger = logger;
    }
    async live(response) {
        // Không có version thì không có gì đúng để báo (bản live phải báo đúng artifact, SPEC-4/DF-01): từ chối, không trả chuỗi rỗng.
        // trim chỉ để phát hiện giá trị rỗng; giá trị hợp lệ được trả nguyên văn.
        if (!this.version?.trim())
            return this.unavailable(response, 'health check failed: RELEASE_VERSION missing');
        try {
            await this.checkDatabase();
        }
        catch (error) {
            return this.unavailable(response, error instanceof DbTimeout ? 'health check failed: database timeout' : 'health check failed: database error', error instanceof DbTimeout ? undefined : error);
        }
        return { status: 'ok', version: this.version };
    }
    // msg tĩnh riêng cho từng nguyên nhân để vận hành phân biệt mà không cần đọc thông điệp lỗi (có thể mang chuỗi kết nối).
    // Reference ID chỉ ghi log phía server (DSN-1/API-90, SPEC-4/DF-08), không trả ra ngoài.
    unavailable(response, msg, err) {
        response.status(503);
        try {
            this.logger.error({ route: 'GET /api/health/live', result: 'error', referenceId: (0, reference_id_1.generateReferenceId)(), status: 503, err }, msg);
        }
        catch {
            // log hỏng không được làm mất phản hồi
        }
        return { status: 'unavailable' };
    }
    // Quá hạn thì HỦY kết nối (release(true)) thay vì để câu truy vấn treo giữ nó: mạng blackhole mà monitor gọi mỗi phút
    // sẽ làm cạn pool (max 10) của cả ứng dụng. release(true) làm pg đóng socket nên câu truy vấn đang treo bị hủy.
    async checkDatabase() {
        let timer;
        let timedOut = false;
        let client;
        const release = (destroy) => {
            const held = client;
            client = undefined;
            held?.release(destroy);
        };
        const work = (async () => {
            const connected = await this.pool.connect();
            client = connected;
            if (timedOut)
                return release(true); // connect() trả muộn sau khi đã quá hạn
            try {
                await connected.query('SELECT 1');
            }
            catch (error) {
                release(true); // lỗi truy vấn có thể là kết nối hỏng: không trả lại pool
                throw error;
            }
            release();
        })();
        try {
            await Promise.race([
                work,
                new Promise((_resolve, reject) => {
                    timer = setTimeout(() => {
                        timedOut = true;
                        release(true);
                        reject(new DbTimeout());
                    }, this.dbTimeoutMs);
                }),
            ]);
        }
        finally {
            clearTimeout(timer);
        }
    }
};
exports.HealthController = HealthController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Get)('live'),
    __param(0, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], HealthController.prototype, "live", null);
exports.HealthController = HealthController = __decorate([
    (0, common_1.Controller)('api/health'),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(exports.RELEASE_VERSION)),
    __param(2, (0, common_1.Inject)(exports.HEALTH_DB_TIMEOUT_MS)),
    __param(3, (0, common_1.Inject)(exports.HEALTH_LOGGER)),
    __metadata("design:paramtypes", [Object, Object, Number, Object])
], HealthController);
