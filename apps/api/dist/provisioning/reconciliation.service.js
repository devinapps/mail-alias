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
exports.ReconciliationService = exports.ALREADY_ACKNOWLEDGED = void 0;
const common_1 = require("@nestjs/common");
const alert_sender_1 = require("../alerts/alert-sender");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const hub_load_reader_1 = require("./hub-load.reader");
const hub_repository_1 = require("./hub.repository");
exports.ALREADY_ACKNOWLEDGED = 'ALREADY_ACKNOWLEDGED';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// SPEC-2/R-14, DSN-1/RZ-35: đối soát mỗi hub. Chỉ đọc Google và ghi reconciliation_run/item; không bao giờ ghi lên Google hay đổi account, hub.
let ReconciliationService = class ReconciliationService {
    pool;
    hubs;
    loads;
    sender;
    constructor(pool, hubs, loads, sender) {
        this.pool = pool;
        this.hubs = hubs;
        this.loads = loads;
        this.sender = sender;
    }
    // Đọc Google của mọi hub trước, rồi ghi lượt và các dòng trong một giao dịch: một hub đọc lỗi thì lỗi đi tiếp và không để lại lượt dở dang.
    async run(trigger) {
        const hubs = await this.hubs.listAll();
        const items = [];
        for (const hub of hubs) {
            const google = await this.loads.read(hub.address);
            // Alias gán trong app theo hub (login admin không có hub nên không vào đây).
            const { rows } = await this.pool.query('SELECT address FROM account WHERE hub_id = $1', [hub.id]);
            const app = new Set(rows.map((row) => row.address));
            for (const address of [...google.addresses].sort()) {
                if (!app.has(address))
                    items.push({ hubId: hub.id, kind: 'google_only', address, appValue: null, googleValue: address });
            }
            for (const address of [...app].sort()) {
                if (!google.addresses.has(address))
                    items.push({ hubId: hub.id, kind: 'app_only', address, appValue: address, googleValue: null });
            }
            if (hub.stored_load !== google.count) {
                items.push({ hubId: hub.id, kind: 'stored_load_mismatch', address: null, appValue: String(hub.stored_load), googleValue: String(google.count) });
            }
        }
        const client = await this.pool.connect();
        let runId;
        try {
            await client.query('BEGIN');
            runId = (await client.query('INSERT INTO reconciliation_run (trigger) VALUES ($1) RETURNING id', [trigger])).rows[0].id;
            for (const item of items) {
                await client.query('INSERT INTO reconciliation_item (run_id, hub_id, address, kind, app_value, google_value) VALUES ($1, $2, $3, $4, $5, $6)', [
                    runId,
                    item.hubId,
                    item.address,
                    item.kind,
                    item.appValue,
                    item.googleValue,
                ]);
            }
            await client.query('COMMIT');
        }
        catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        }
        finally {
            client.release();
        }
        if (items.length > 0) {
            // Cảnh báo chỉ nêu số lượng, không nêu địa chỉ; AlertSender.send không bao giờ ném.
            const hubCount = new Set(items.map((item) => item.hubId)).size;
            await this.sender?.send({
                subject: 'Đối soát hub có chênh lệch',
                text: `Lượt đối soát ${runId} có ${items.length} chênh lệch trên ${hubCount} hub. Xem báo cáo đối soát trong trang quản trị.`,
            });
        }
        return runId;
    }
    // DSN-1/API-59 (xem): lượt mới nhất, mọi hub kể cả hub không có chênh lệch.
    async latest() {
        const runs = await this.pool.query('SELECT id, started_at, trigger FROM reconciliation_run ORDER BY started_at DESC, id DESC LIMIT 1');
        const latestRun = runs.rows[0];
        if (latestRun === undefined)
            return { run_id: null, started_at: null, trigger: null, hubs: [] };
        const hubs = await this.hubs.listAll();
        const { rows } = await this.pool.query('SELECT id, hub_id, kind, address, app_value, google_value, acknowledged_at FROM reconciliation_item WHERE run_id = $1 ORDER BY kind, address, id', [latestRun.id]);
        return {
            run_id: latestRun.id,
            started_at: latestRun.started_at,
            trigger: latestRun.trigger,
            hubs: hubs.map((hub) => ({
                hub_id: hub.id,
                address: hub.address,
                items: rows.filter((row) => row.hub_id === hub.id).map(({ hub_id: _hubId, ...item }) => item),
            })),
        };
    }
    // DSN-1/API-59 (acknowledge), SPEC-2/R-14, DSN-1/RZ-35: mọi loại chênh lệch chỉ UPDATE hub.stored_load (về số địa chỉ Google đang chuyển về hub, đọc lúc xác nhận)
    // và đánh dấu đã xem; không bao giờ ghi lên Google hay đổi account, kể cả địa chỉ còn trên hub cũ sau lần chuyển hub.
    async acknowledge(itemId, accountId) {
        if (!UUID.test(itemId))
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
        const found = await this.pool.query('SELECT h.address, i.acknowledged_at FROM reconciliation_item i JOIN hub h ON h.id = i.hub_id WHERE i.id = $1', [itemId]);
        const item = found.rows[0];
        if (item === undefined)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
        if (item.acknowledged_at !== null)
            throw new error_codes_1.AppError(exports.ALREADY_ACKNOWLEDGED, 409);
        // Đọc Google trước giao dịch: đọc lỗi thì không đổi gì.
        const google = await this.loads.read(item.address);
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            // Hai lần xác nhận cùng lúc: chỉ một lần giành được dòng.
            const claimed = await client.query('UPDATE reconciliation_item SET acknowledged_at = now(), acknowledged_by = $2 WHERE id = $1 AND acknowledged_at IS NULL RETURNING hub_id', [itemId, accountId]);
            if (claimed.rows[0] === undefined)
                throw new error_codes_1.AppError(exports.ALREADY_ACKNOWLEDGED, 409);
            await client.query('UPDATE hub SET stored_load = $2 WHERE id = $1', [claimed.rows[0].hub_id, google.count]);
            await client.query('COMMIT');
        }
        catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        }
        finally {
            client.release();
        }
        return { stored_load: google.count };
    }
};
exports.ReconciliationService = ReconciliationService;
exports.ReconciliationService = ReconciliationService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(3, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [Function, hub_repository_1.HubRepository,
        hub_load_reader_1.HubLoadReader,
        alert_sender_1.AlertSender])
], ReconciliationService);
