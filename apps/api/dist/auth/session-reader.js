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
Object.defineProperty(exports, "__esModule", { value: true });
exports.CookieSessionReader = void 0;
const common_1 = require("@nestjs/common");
const alert_incident_service_1 = require("../alerts/alert-incident.service");
const session_cookie_1 = require("../common/session-cookie");
const session_service_1 = require("./session.service");
// Cổng đọc phiên của SessionGuard (PLAN-1/TK-12): cookie phiên của app → băm → dòng `session` còn hạn. Mọi thứ khác là null (401).
let CookieSessionReader = class CookieSessionReader {
    sessions;
    alerts;
    constructor(sessions, alerts) {
        this.sessions = sessions;
        this.alerts = alerts;
    }
    async read(request) {
        const token = (0, session_cookie_1.readSessionToken)(request);
        if (token === undefined)
            return null;
        const live = await this.sessions.resolve(token);
        if (live === null)
            return null;
        // DSN-1/API-18, SPEC-1/R-08: alias đang có phiên mà mất hub dùng được thì 401 (không hub nào khác được dùng) kèm cảnh báo, gửi sau khi trả phản hồi.
        if (live.hub !== 'usable') {
            if (live.hub === 'no_hub')
                this.alerts.notifyNoHub({ id: live.accountId, address: live.address });
            else
                this.alerts.notifyHubUnreachable(live.hubId);
            return null;
        }
        return { accountId: live.accountId, role: live.role, mustChangePassword: live.mustChangePassword };
    }
};
exports.CookieSessionReader = CookieSessionReader;
exports.CookieSessionReader = CookieSessionReader = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [session_service_1.SessionService,
        alert_incident_service_1.AlertIncidentService])
], CookieSessionReader);
