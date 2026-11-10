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
exports.DelegationCheckService = exports.DelegationIncidentRepository = exports.DIRECTORY_ADMIN_INCIDENT_SUBJECT = exports.HUB_SCOPES = exports.DIRECTORY_ADMIN_SCOPES = void 0;
const common_1 = require("@nestjs/common");
const alert_sender_1 = require("../alerts/alert-sender");
const session_service_1 = require("../auth/session.service");
const config_module_1 = require("../common/config/config.module");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const directory_client_1 = require("../google/directory.client");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_errors_1 = require("../google/google-errors");
const google_auth_service_1 = require("../google/google-auth.service");
const google_flow_1 = require("../google/google-flow");
const scopes_1 = require("../google/scopes");
const google_error_explainer_1 = require("./google-error-explainer");
// Scope nào cần kiểm cho loại subject nào (SPEC-2/R-16: quản trị viên directory và hộp thư hub). Directory và Groups Settings luôn mạo danh
// quản trị viên directory; Gmail, Calendar và Drive đi dưới hộp thư hub.
exports.DIRECTORY_ADMIN_SCOPES = [
    { scope: scopes_1.GOOGLE_SCOPES.directory_user_readonly, api: google_error_explainer_1.API_NAMES.adminSdk },
    { scope: scopes_1.GOOGLE_SCOPES.directory_user, api: google_error_explainer_1.API_NAMES.adminSdk },
    { scope: scopes_1.GOOGLE_SCOPES.directory_group, api: google_error_explainer_1.API_NAMES.adminSdk },
    { scope: scopes_1.GOOGLE_SCOPES.groups_settings, api: google_error_explainer_1.API_NAMES.groupsSettings },
];
exports.HUB_SCOPES = [
    { scope: scopes_1.GOOGLE_SCOPES.gmail_modify, api: google_error_explainer_1.API_NAMES.gmail },
    { scope: scopes_1.GOOGLE_SCOPES.gmail_settings_sharing, api: google_error_explainer_1.API_NAMES.gmail },
    { scope: scopes_1.GOOGLE_SCOPES.gmail_send, api: google_error_explainer_1.API_NAMES.gmail },
    { scope: scopes_1.GOOGLE_SCOPES.calendar_readonly, api: google_error_explainer_1.API_NAMES.calendar },
    { scope: scopes_1.GOOGLE_SCOPES.drive_readonly, api: google_error_explainer_1.API_NAMES.drive },
];
// DSN-1/DM-46: khóa sự cố (subject_kind, subject, check_name). Hub: ('hub', id của hub, scope). Quản trị viên directory không thuộc hub nào nên dùng
// ('environment', 'directory_admin', scope); DM-46 nói subject của 'environment' là tên môi trường nhưng cấu hình chưa có tên đó.
exports.DIRECTORY_ADMIN_INCIDENT_SUBJECT = 'directory_admin';
let DelegationIncidentRepository = class DelegationIncidentRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // true cho đúng một người gọi khi mở được sự cố mới (chưa có sự cố chưa resolved cùng khóa).
    async open(kind, subject, check, at) {
        const { rowCount } = await this.pool.query(`INSERT INTO alert_incident (subject_kind, subject, check_name, started_at, last_notified_at) VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (subject_kind, subject, check_name) WHERE resolved_at IS NULL DO NOTHING`, [kind, subject, check, at]);
        return rowCount === 1;
    }
    async resolve(kind, subject, check, at) {
        await this.pool.query('UPDATE alert_incident SET resolved_at = $4 WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL', [kind, subject, check, at]);
    }
};
exports.DelegationIncidentRepository = DelegationIncidentRepository;
exports.DelegationIncidentRepository = DelegationIncidentRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Object])
], DelegationIncidentRepository);
// SPEC-2/R-16, DSN-1/RZ-37, DSN-1/API-58: một hàm dùng chung cho lượt chạy tay (POST /api/admin/health/delegation) và cron (PLAN-3/TK-34).
// Với mỗi subject (quản trị viên directory, mỗi hub enabled) và mỗi scope: xin token RIÊNG, mới (`fresh`, không cache), qua GoogleAuthService
// (cổng mạo danh chạy trước). Token bị bỏ ngay sau khi biết kết quả: không lưu, không log, không đưa vào kết quả hay thư cảnh báo.
// API chưa bật không lộ ở bước lấy token (token vẫn cấp được) nên mỗi (subject, API) có thêm một lời gọi đọc nhỏ bằng client sẵn có,
// chỉ khi token của đúng scope mà lời gọi đó dùng đã qua, để lỗi token của scope khác không bị gán cho API.
let DelegationCheckService = class DelegationCheckService {
    pool;
    clock;
    incidents;
    config;
    auth;
    directory;
    gmail;
    sender;
    logger = (0, logger_1.createLogger)().child({ component: 'delegation-check' });
    constructor(pool, clock, incidents, config, auth, directory, gmail, sender) {
        this.pool = pool;
        this.clock = clock;
        this.incidents = incidents;
        this.config = config;
        this.auth = auth;
        this.directory = directory;
        this.gmail = gmail;
        this.sender = sender;
    }
    get available() {
        return this.config !== undefined && this.auth !== undefined && this.directory !== undefined && this.gmail !== undefined;
    }
    async run() {
        const auth = this.auth;
        if (this.config === undefined || auth === undefined || this.directory === undefined || this.gmail === undefined)
            throw new Error('DelegationCheckService: Google chưa được nối');
        const hubs = await this.pool.query("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
        const targets = [
            { subject: this.config.google.directory_admin, scopes: exports.DIRECTORY_ADMIN_SCOPES },
            ...hubs.rows.map((hub) => ({ subject: hub.address, hubId: hub.id, scopes: exports.HUB_SCOPES })),
        ];
        // Từng subject, từng scope một (SPEC-2/R-16).
        const tokens = new Map();
        for (const target of targets) {
            const outcomes = new Map();
            for (const { scope } of target.scopes) {
                outcomes.set(scope, await this.requestToken(auth, target.subject, scope));
            }
            tokens.set(target, outcomes);
        }
        const authorizedElsewhere = [...tokens.values()].some((outcomes) => [...outcomes.values()].some((outcome) => outcome.ok));
        const results = [];
        for (const target of targets) {
            const outcomes = tokens.get(target);
            const probes = new Map();
            for (const { scope, api } of target.scopes) {
                const outcome = outcomes.get(scope);
                let failure = outcome.ok ? undefined : { error: outcome.error };
                if (outcome.ok) {
                    const probeError = await this.probe(target, api, outcomes, probes);
                    if (probeError !== undefined)
                        failure = { error: probeError.error, api };
                }
                results.push(this.resultOf(target, scope, failure, authorizedElsewhere));
            }
        }
        await this.report(results);
        return { results };
    }
    async requestToken(auth, mailbox, scope) {
        try {
            // Token chỉ sống trong lời gọi này; chỉ biết xin được hay không.
            await auth.getAccessToken({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox, scope, fresh: true });
            return { ok: true };
        }
        catch (error) {
            return { ok: false, error };
        }
    }
    // Một lời gọi đọc cho mỗi (subject, API), nhớ kết quả cho các scope còn lại của API đó. Calendar và Drive chưa có client nên chỉ kiểm token.
    async probe(target, api, outcomes, memo) {
        const call = this.probeFor(target, api);
        if (call === undefined)
            return undefined;
        // Chỉ chạy khi token của chính scope mà lời gọi dùng đã qua.
        if (outcomes.get(call.scope)?.ok !== true)
            return undefined;
        if (!memo.has(api)) {
            try {
                await call.run();
                memo.set(api, undefined);
            }
            catch (error) {
                memo.set(api, call.tolerate?.(error) ? undefined : { error });
            }
        }
        return memo.get(api);
    }
    probeFor(target, api) {
        const flow = google_flow_1.GOOGLE_FLOW.hub;
        switch (api) {
            case google_error_explainer_1.API_NAMES.adminSdk:
                return { scope: scopes_1.GOOGLE_SCOPES.directory_user_readonly, run: () => this.directory.getUser(flow, target.subject) };
            case google_error_explainer_1.API_NAMES.groupsSettings:
                // Địa chỉ này không phải group: 404 nghĩa là API đã bật và trả lời được.
                return { scope: scopes_1.GOOGLE_SCOPES.groups_settings, run: () => this.directory.getGroupSettings(flow, target.subject), tolerate: (error) => error instanceof google_errors_1.GoogleNotFoundError };
            case google_error_explainer_1.API_NAMES.gmail:
                return { scope: scopes_1.GOOGLE_SCOPES.gmail_modify, run: () => this.gmail.listSendAs({ flow, mailbox: target.subject }) };
            default:
                return undefined;
        }
    }
    resultOf(target, scope, failure, authorizedElsewhere) {
        const base = { subject: target.subject, scope, ...(target.hubId === undefined ? {} : { hubId: target.hubId }) };
        if (failure === undefined)
            return { ...base, ok: true, explanation: null };
        const explanation = (0, google_error_explainer_1.explainGoogleFailure)(failure.error, { authorizedElsewhere, mailbox: target.subject, scope }, failure.api);
        // Log chỉ mang scope và loại lỗi: không địa chỉ, không thân phản hồi, không token.
        this.logger.warn({ scope, kind: (0, google_error_explainer_1.classifyGoogleFailure)(failure.error, { authorizedElsewhere }).kind }, 'Delegation health check failed');
        return { ...base, ok: false, explanation: explanation.text, kind: explanation.kind };
    }
    // Sự cố theo khóa (DM-46): chỉ lỗi mới mở sự cố mới mới vào thư; lượt sau cùng lỗi thì không gửi lại, cặp đã đạt thì đóng sự cố.
    // Một thư cho cả lượt. Lỗi ghi sự cố hay gửi thư chỉ ghi log, không làm mất kết quả của lượt kiểm.
    async report(results) {
        try {
            const now = this.clock.now();
            const fresh = [];
            for (const result of results) {
                const kind = result.hubId === undefined ? 'environment' : 'hub';
                const subject = result.hubId ?? exports.DIRECTORY_ADMIN_INCIDENT_SUBJECT;
                if (result.ok)
                    await this.incidents.resolve(kind, subject, result.scope, now);
                else if (await this.incidents.open(kind, subject, result.scope, now))
                    fresh.push(result);
            }
            if (fresh.length === 0)
                return;
            if (this.sender === undefined) {
                this.logger.warn('Chưa cấu hình bộ gửi cảnh báo (AlertSender): sự cố đã ghi, chưa gửi thư');
                return;
            }
            await this.sender.send({
                subject: `Cảnh báo health check delegation: ${fresh.length} lỗi mới`,
                text: fresh.map((result) => `${result.subject} | ${result.scope}: ${result.explanation}`).join('\n\n'),
            });
        }
        catch (error) {
            this.logger.error({ err: error }, 'Không xử lý được cảnh báo health check delegation');
        }
    }
};
exports.DelegationCheckService = DelegationCheckService;
exports.DelegationCheckService = DelegationCheckService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __param(3, (0, common_1.Optional)()),
    __param(3, (0, common_1.Inject)(config_module_1.CONFIG)),
    __param(4, (0, common_1.Optional)()),
    __param(5, (0, common_1.Optional)()),
    __param(6, (0, common_1.Optional)()),
    __param(7, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [Function, Object, DelegationIncidentRepository, Object, google_auth_service_1.GoogleAuthService,
        directory_client_1.DirectoryClient,
        gmail_mail_client_1.GmailMailClient,
        alert_sender_1.AlertSender])
], DelegationCheckService);
