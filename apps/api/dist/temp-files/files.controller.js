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
exports.FilesController = void 0;
exports.contentDisposition = contentDisposition;
const common_1 = require("@nestjs/common");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const attachment_list_1 = require("../mail/attachment-list");
// RFC 5987: attr-char không gồm ' ( ) * (encodeURIComponent để chúng nguyên).
const encodeName = (name) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
// SPEC-3/R-20, DSN-1/RZ-64: luôn giao dạng tải về, tên gốc ở filename* (UTF-8) kèm phần dự phòng chỉ ASCII cho client cũ.
function contentDisposition(name) {
    const shown = name === '' ? 'attachment' : name;
    const fallback = shown.replace(/[^\x20-\x7e]|["\\;%]/g, '_');
    return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeName(shown)}`;
}
// DSN-1/API-79. SPEC-3/R-20, AC-46: Content-Type luôn application/octet-stream (kiểu của đính kèm không bao giờ tới trình duyệt nên a.html và b.svg không mở thành
// trang) cùng nosniff. Link của alias khác hay sai chữ ký: 404; quá hạn: 410. SPEC-3/R-29: @Roles('alias').
let FilesController = class FilesController {
    links;
    constructor(links) {
        this.links = links;
    }
    async file(request, response, token) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        const { name, bytes } = await this.links.download(session, token);
        response.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': contentDisposition(name),
            'X-Content-Type-Options': 'nosniff',
            'Content-Length': String(bytes.length),
            'Cache-Control': 'private, no-store',
        });
        response.end(bytes);
    }
};
exports.FilesController = FilesController;
__decorate([
    (0, common_1.Get)(':token'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __param(2, (0, common_1.Param)('token')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Function, String]),
    __metadata("design:returntype", Promise)
], FilesController.prototype, "file", null);
exports.FilesController = FilesController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/files'),
    __metadata("design:paramtypes", [attachment_list_1.AttachmentLinkService])
], FilesController);
