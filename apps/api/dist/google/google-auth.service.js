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
exports.GoogleAuthService = void 0;
const common_1 = require("@nestjs/common");
const impersonation_gate_1 = require("./impersonation-gate");
const token_provider_1 = require("./token-provider");
// DSN-1/CMP-05: cửa duy nhất để xin access token Google. Cổng mạo danh (SPEC-2/R-15, DSN-1/RZ-36) chạy trước, ở MỖI lần xin
// kể cả khi token đã có trong cache, để hub vừa bị gỡ khỏi danh sách mất quyền ngay; chỉ sau khi qua cổng mới đụng tới cache hay Google.
let GoogleAuthService = class GoogleAuthService {
    gate;
    tokens;
    constructor(gate, tokens) {
        this.gate = gate;
        this.tokens = tokens;
    }
    async getAccessToken(request) {
        await this.gate.assertAllowed(request.flow, request.mailbox);
        return this.tokens.getToken({ subject: request.mailbox, scope: request.scope, fresh: request.fresh });
    }
};
exports.GoogleAuthService = GoogleAuthService;
exports.GoogleAuthService = GoogleAuthService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(impersonation_gate_1.ImpersonationGate)),
    __param(1, (0, common_1.Inject)(token_provider_1.TokenProvider)),
    __metadata("design:paramtypes", [impersonation_gate_1.ImpersonationGate,
        token_provider_1.TokenProvider])
], GoogleAuthService);
