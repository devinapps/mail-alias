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
exports.DirectoryConflictChecker = exports.DIRECTORY_CONFLICT_CODE = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const directory_client_1 = require("../google/directory.client");
const google_errors_1 = require("../google/google-errors");
// SPEC-2/R-03, DSN-1/RZ-24: mã lỗi 409 khi directory Google đã có bên giữ địa chỉ; `details.holder` nêu loại bên giữ.
exports.DIRECTORY_CONFLICT_CODE = 'DIRECTORY_ADDRESS_CONFLICT';
const normalize = (address) => address.trim().toLowerCase();
// Bộ kiểm không ghi: chỉ users.get và groups.get (Google nhận cả alias làm khóa user nên một users.get cũng tra ra alias của user), cộng members.list
// cho ngoại lệ gửi lại. Không đọc cơ sở dữ liệu: tài khoản đã xóa không còn dòng (DSN-1/DM-04) và bản ghi deleted cũ không chặn tạo lại; điều
// quyết định là Google còn ai giữ địa chỉ hay không. Giả định: user hay group đã xóa ở Directory trả 404 (không dùng showDeleted), nên 404 nghĩa là
// không ai giữ. Mọi lỗi khác của Google đi tiếp nguyên vẹn, không bao giờ coi là trống. Lỗi 409 chỉ mang loại bên giữ, không mang địa chỉ chính
// của user chủ alias hay thành viên của group.
let DirectoryConflictChecker = class DirectoryConflictChecker {
    directory;
    constructor(directory) {
        this.directory = directory;
    }
    async assertAddressFree(flow, request) {
        const address = normalize(request.address);
        const user = await this.findOrNull(() => this.directory.getUser(flow, address));
        if (user !== null)
            throw conflict(normalize(user.primaryEmail) === address ? 'workspace_user' : 'workspace_user_alias');
        const group = await this.findOrNull(() => this.directory.getGroup(flow, address));
        if (group === null)
            return;
        // SPEC-2/R-03: ngoại lệ duy nhất, group mang đúng địa chỉ của chính alias đang gửi lại và hub dự định đã là thành viên.
        if (request.resend !== undefined && normalize(group.email) === address && (await this.hasMember(flow, address, request.resend.hubAddress)))
            return;
        throw conflict('group');
    }
    async hasMember(flow, groupKey, memberAddress) {
        const wanted = normalize(memberAddress);
        return (await this.directory.listMembers(flow, groupKey)).some((member) => normalize(member.email) === wanted);
    }
    async findOrNull(read) {
        try {
            return await read();
        }
        catch (error) {
            if (error instanceof google_errors_1.GoogleNotFoundError)
                return null;
            throw error;
        }
    }
};
exports.DirectoryConflictChecker = DirectoryConflictChecker;
exports.DirectoryConflictChecker = DirectoryConflictChecker = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(directory_client_1.DirectoryClient)),
    __metadata("design:paramtypes", [Object])
], DirectoryConflictChecker);
const conflict = (holder) => new error_codes_1.AppError(exports.DIRECTORY_CONFLICT_CODE, 409, { holder });
