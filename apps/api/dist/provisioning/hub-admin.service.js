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
exports.HubAdminService = exports.INVALID_CAPACITY = exports.HUB_HAS_ACCOUNTS = exports.HUB_ALREADY_ENABLED = exports.HUB_ALREADY_DISABLED = exports.HUB_NOT_FOUND = exports.HUB_IMPERSONATION_FAILED = exports.HUB_IS_DIRECTORY_ADMIN = exports.HUB_ALREADY_EXISTS = exports.HUB_NOT_LICENSED_USER = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const directory_client_1 = require("../google/directory.client");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_errors_1 = require("../google/google-errors");
const google_auth_service_1 = require("../google/google-auth.service");
const google_flow_1 = require("../google/google-flow");
const impersonation_gate_1 = require("../google/impersonation-gate");
const google_error_explainer_1 = require("../health/google-error-explainer");
const delegation_check_service_1 = require("../health/delegation-check.service");
exports.HUB_NOT_LICENSED_USER = 'HUB_NOT_LICENSED_USER';
exports.HUB_ALREADY_EXISTS = 'HUB_ALREADY_EXISTS';
exports.HUB_IS_DIRECTORY_ADMIN = 'HUB_IS_DIRECTORY_ADMIN';
exports.HUB_IMPERSONATION_FAILED = 'HUB_IMPERSONATION_FAILED';
exports.HUB_NOT_FOUND = 'HUB_NOT_FOUND';
exports.HUB_ALREADY_DISABLED = 'HUB_ALREADY_DISABLED';
exports.HUB_ALREADY_ENABLED = 'HUB_ALREADY_ENABLED';
exports.HUB_HAS_ACCOUNTS = 'HUB_HAS_ACCOUNTS';
exports.INVALID_CAPACITY = 'INVALID_CAPACITY';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = 'id, address, state, retiring, capacity, stored_load, unreachable_since';
// SPEC-2/R-13: sức chứa mặc định của hub là 30.
const DEFAULT_CAPACITY = 30;
let HubAdminService = class HubAdminService {
    pool;
    config;
    directory;
    gmail;
    auth;
    gate;
    constructor(pool, config, directory, gmail, auth, gate) {
        this.pool = pool;
        this.config = config;
        this.directory = directory;
        this.gmail = gmail;
        this.auth = auth;
        this.gate = gate;
    }
    // DSN-1/API-40, DSN-1/RZ-34, SPEC-2/R-13: users.get (có licence, không isAdmin, không phải quản trị viên directory, chưa là hub), rồi xác nhận mạo danh
    // được hộp thư; lỗi ở bất kỳ bước nào thì không INSERT.
    async add(rawAddress) {
        const { directory, gmail, auth, gate } = this;
        if (directory === undefined || gmail === undefined || auth === undefined || gate === undefined)
            throw new error_codes_1.AppError('NOT_IMPLEMENTED', 501);
        const address = rawAddress.trim().toLowerCase();
        if (address === this.config.google.directory_admin.trim().toLowerCase())
            throw new error_codes_1.AppError(exports.HUB_IS_DIRECTORY_ADMIN, 409);
        const existing = await this.pool.query('SELECT 1 FROM hub WHERE address = $1', [address]);
        if (existing.rowCount !== 0)
            throw new error_codes_1.AppError(exports.HUB_ALREADY_EXISTS, 409);
        const user = await this.findUser(directory, address);
        // Group, alias và địa chỉ không có trên Google đều không phải user có licence; admin Workspace bị loại như quản trị viên.
        if (user === undefined || user.isMailboxSetup !== true || user.isAdmin === true)
            throw new error_codes_1.AppError(exports.HUB_NOT_LICENSED_USER, 409);
        // Địa chỉ ứng viên nằm trong allowlist của luồng candidate_hub chỉ trong lần này (DSN-1/RZ-36).
        const release = gate.grantCandidateHub(address);
        try {
            const explanation = await this.checkImpersonation(auth, gmail, address);
            if (explanation !== null)
                throw new error_codes_1.AppError(exports.HUB_IMPERSONATION_FAILED, 422, { explanation });
        }
        finally {
            release();
        }
        try {
            const { rows } = await this.pool.query(`INSERT INTO hub (address, state, capacity) VALUES ($1, 'enabled', $2)
         RETURNING id, address, state, retiring, capacity, stored_load, unreachable_since`, [address, DEFAULT_CAPACITY]);
            return rows[0];
        }
        catch (error) {
            // Hai lần thêm đồng thời: unique của hub.address quyết định.
            if (error.code === '23505')
                throw new error_codes_1.AppError(exports.HUB_ALREADY_EXISTS, 409);
            throw error;
        }
    }
    // DSN-1/API-41, DSN-1/RZ-34, SPEC-2/R-13: tắt bị từ chối nếu còn bất kỳ account nào có hub_id này (mọi state). Khóa dòng hub (FOR UPDATE) xung
    // đột với khóa khóa ngoại của INSERT account nên không có account mới lọt vào giữa lúc đếm và lúc đổi state.
    async disable(id) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const hub = await this.lock(client, id);
            if (hub.state === 'disabled')
                throw new error_codes_1.AppError(exports.HUB_ALREADY_DISABLED, 409);
            const accounts = await client.query('SELECT 1 FROM account WHERE hub_id = $1 LIMIT 1', [id]);
            if (accounts.rowCount !== 0)
                throw new error_codes_1.AppError(exports.HUB_HAS_ACCOUNTS, 409);
            await client.query("UPDATE hub SET state = 'disabled' WHERE id = $1", [id]);
            await client.query('COMMIT');
            return { state: 'disabled' };
        }
        catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        }
        finally {
            client.release();
        }
    }
    // DSN-1/API-42, DSN-1/RZ-34, SPEC-2/R-13, R-16: bật lại chỉ khi vẫn mạo danh được hộp thư (cùng kiểm tra của thêm hub); lỗi thì không UPDATE và
    // lời giải thích là của health check.
    async enable(id) {
        const { auth, gmail, gate } = this;
        if (auth === undefined || gmail === undefined || gate === undefined)
            throw new error_codes_1.AppError('NOT_IMPLEMENTED', 501);
        const hub = await this.find(id);
        if (hub.state === 'enabled')
            throw new error_codes_1.AppError(exports.HUB_ALREADY_ENABLED, 409);
        const release = gate.grantCandidateHub(hub.address);
        try {
            const explanation = await this.checkImpersonation(auth, gmail, hub.address);
            if (explanation !== null)
                throw new error_codes_1.AppError(exports.HUB_IMPERSONATION_FAILED, 422, { explanation });
        }
        finally {
            release();
        }
        await this.pool.query("UPDATE hub SET state = 'enabled' WHERE id = $1", [id]);
        return { state: 'enabled' };
    }
    // DSN-1/API-43, SPEC-2/R-13: số nguyên 1..30; nhỏ hơn tải vẫn lưu (hub chỉ ngừng nhận alias mới, không alias nào bị chuyển).
    async setCapacity(id, capacity) {
        if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1 || capacity > 30)
            throw new error_codes_1.AppError(exports.INVALID_CAPACITY, 400);
        await this.find(id);
        const { rows } = await this.pool.query(`UPDATE hub SET capacity = $2 WHERE id = $1 RETURNING ${COLUMNS}`, [id, capacity]);
        return rows[0];
    }
    async find(id) {
        const { rows } = await this.pool.query(`SELECT ${COLUMNS} FROM hub WHERE id = $1`, [UUID.test(id) ? id : null]);
        if (rows[0] === undefined)
            throw new error_codes_1.AppError(exports.HUB_NOT_FOUND, 404);
        return rows[0];
    }
    async lock(client, id) {
        const { rows } = await client.query(`SELECT ${COLUMNS} FROM hub WHERE id = $1 FOR UPDATE`, [UUID.test(id) ? id : null]);
        if (rows[0] === undefined)
            throw new error_codes_1.AppError(exports.HUB_NOT_FOUND, 404);
        return rows[0];
    }
    async findUser(directory, address) {
        try {
            return await directory.getUser(google_flow_1.GOOGLE_FLOW.candidate_hub, address);
        }
        catch (error) {
            if (error instanceof google_errors_1.GoogleNotFoundError)
                return undefined;
            throw error;
        }
    }
    // Cùng cách của health check: từng scope một token riêng, rồi một lời gọi Gmail; trả lời giải thích của lỗi đầu tiên, null khi đạt.
    async checkImpersonation(auth, gmail, address) {
        const failures = [];
        let anyOk = false;
        for (const { scope } of delegation_check_service_1.HUB_SCOPES) {
            try {
                await auth.getAccessToken({ flow: google_flow_1.GOOGLE_FLOW.candidate_hub, mailbox: address, scope, fresh: true });
                anyOk = true;
            }
            catch (error) {
                failures.push({ error, scope });
            }
        }
        const first = failures[0];
        if (first !== undefined)
            return (0, google_error_explainer_1.explainGoogleFailure)(first.error, { authorizedElsewhere: anyOk, mailbox: address, scope: first.scope }).text;
        try {
            await gmail.listSendAs({ flow: google_flow_1.GOOGLE_FLOW.candidate_hub, mailbox: address });
        }
        catch (error) {
            return (0, google_error_explainer_1.explainGoogleFailure)(error, { authorizedElsewhere: true, mailbox: address }, google_error_explainer_1.API_NAMES.gmail).text;
        }
        return null;
    }
};
exports.HubAdminService = HubAdminService;
exports.HubAdminService = HubAdminService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(config_module_1.CONFIG)),
    __param(2, (0, common_1.Optional)()),
    __param(3, (0, common_1.Optional)()),
    __param(4, (0, common_1.Optional)()),
    __param(5, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [Function, Object, directory_client_1.DirectoryClient,
        gmail_mail_client_1.GmailMailClient,
        google_auth_service_1.GoogleAuthService,
        impersonation_gate_1.ImpersonationGate])
], HubAdminService);
