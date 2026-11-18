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
exports.SendController = void 0;
const common_1 = require("@nestjs/common");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const send_dto_1 = require("./send.dto");
const send_service_1 = require("./send.service");
// DSN-1/API-76. SPEC-3/R-29: @Roles('alias').
let SendController = class SendController {
    sends;
    constructor(sends) {
        this.sends = sends;
    }
    send(request, body) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.sends.send(session, body);
    }
};
exports.SendController = SendController;
__decorate([
    (0, common_1.Post)('send'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, send_dto_1.SendMailDto]),
    __metadata("design:returntype", Promise)
], SendController.prototype, "send", null);
exports.SendController = SendController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [send_service_1.SendService])
], SendController);
