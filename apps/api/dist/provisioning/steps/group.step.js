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
exports.GroupStep = exports.GROUP_SETTINGS = exports.GROUP_STEP_NAME = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../../common/errors/error-codes");
const directory_client_1 = require("../../google/directory.client");
const google_errors_1 = require("../../google/google-errors");
const read_back_1 = require("../../google/read-back");
const directory_conflict_checker_1 = require("../directory-conflict.checker");
exports.GROUP_STEP_NAME = 'group';
// SPEC-2/R-05: nhận mail từ mọi người, chỉ tham gia qua lời mời, không thành viên ngoài, không kiểm duyệt, có lưu trữ thư. Tên và giá trị trường theo
// Groups Settings API; "có lưu trữ" là isArchived (archiveOnly là việc khác: đóng group với thư mới, không được đặt).
exports.GROUP_SETTINGS = Object.freeze({
    whoCanPostMessage: 'ANYONE_CAN_POST',
    whoCanJoin: 'INVITED_CAN_JOIN',
    allowExternalMembers: 'false',
    messageModerationLevel: 'MODERATE_NONE',
    isArchived: 'true',
});
const normalize = (address) => address.trim().toLowerCase();
let GroupStep = class GroupStep {
    directory;
    conflicts;
    name = exports.GROUP_STEP_NAME;
    constructor(directory, conflicts) {
        this.directory = directory;
        this.conflicts = conflicts;
    }
    async run(ctx) {
        const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
        try {
            await this.apply(ctx, firstCallAt);
            return { step: this.name, status: 'done', firstCallAt };
        }
        catch (error) {
            return { step: this.name, status: 'failed', firstCallAt, failure: this.toFailure(error) };
        }
    }
    async apply(ctx, firstCallAt) {
        // Giai đoạn 1: groups.insert. Xung đột 409 không tự nó là thành công (SPEC-2/R-06): chỉ nhận khi group của chính địa chỉ này có hub là thành viên
        // (chạy lại bước đã tạo sẵn), nên group hay user của bên khác không bao giờ bị đổi cài đặt. `read` trả true ngay: việc đọc lại có hạn 10 phút
        // là một lần ở giai đoạn 2, vì độ trễ lan truyền của ba lệnh ghi chạy song song chứ không cộng dồn.
        await (0, read_back_1.confirmWithReadBack)({
            name: this.name,
            write: () => this.directory.insertGroup(ctx.flow, { email: ctx.address, name: ctx.address }),
            read: async () => true,
            conflict: { intendedHolder: ctx.hubAddress, lookupHolder: () => this.lookupHolder(ctx) },
        }, firstCallAt, { clock: ctx.clock });
        // Giai đoạn 2: cài đặt và thành viên duy nhất là hub (SPEC-2/R-05), chỉ xong khi đọc lại đúng cả hai (DSN-1/RZ-26).
        await (0, read_back_1.confirmWithReadBack)({
            name: this.name,
            write: async () => {
                await this.directory.updateGroupSettings(ctx.flow, ctx.address, { ...exports.GROUP_SETTINGS });
                await this.insertHubMember(ctx);
            },
            read: () => this.readBack(ctx),
        }, firstCallAt, { clock: ctx.clock });
    }
    // 409 của members.insert nghĩa là hub đã là thành viên (chạy lại): bỏ qua, và vẫn chỉ tính xong khi đọc lại thấy danh sách đúng [hub].
    async insertHubMember(ctx) {
        try {
            await this.directory.insertMember(ctx.flow, ctx.address, { email: ctx.hubAddress });
        }
        catch (error) {
            if ((0, read_back_1.googleErrorInfo)(error)?.status !== 409)
                throw error;
        }
    }
    // Đọc lại từ Google: cài đặt đúng từng giá trị và danh sách thành viên đúng duy nhất hub. 404 do đọc lại (chưa lan truyền) được confirmWithReadBack tính là chưa thấy.
    async readBack(ctx) {
        const settings = await this.directory.getGroupSettings(ctx.flow, ctx.address);
        if (!Object.entries(exports.GROUP_SETTINGS).every(([field, value]) => settings[field] === value))
            return false;
        const members = await this.directory.listMembers(ctx.flow, ctx.address);
        return members.length === 1 && normalize(members[0].email) === normalize(ctx.hubAddress);
    }
    // Bên giữ địa chỉ sau 409: loại bên giữ từ bộ kiểm directory (TK-11); nếu bộ kiểm cho qua mà group của địa chỉ có thật (ngoại lệ gửi lại: hub là thành viên)
    // thì bên giữ là hub dự định; nếu cho qua vì không thấy gì (Google chưa lan truyền) thì không tra ra bên giữ và bước thất bại.
    async lookupHolder(ctx) {
        try {
            await this.conflicts.assertAddressFree(ctx.flow, { address: ctx.address, resend: { hubAddress: ctx.hubAddress } });
        }
        catch (error) {
            if (error instanceof error_codes_1.AppError && error.code === directory_conflict_checker_1.DIRECTORY_CONFLICT_CODE)
                return error.details?.holder;
            throw error;
        }
        try {
            await this.directory.getGroup(ctx.flow, ctx.address);
            return ctx.hubAddress;
        }
        catch (error) {
            if (error instanceof google_errors_1.GoogleNotFoundError)
                return undefined;
            throw error;
        }
    }
    toFailure(error) {
        if (error instanceof read_back_1.ReadBackTimeoutError)
            return { kind: 'timeout', message: error.message };
        if (error instanceof read_back_1.ConflictHolderError)
            return { kind: 'conflict', message: error.message, ...(error.holder === undefined ? {} : { holder: error.holder }) };
        const info = (0, read_back_1.googleErrorInfo)(error);
        if (info === undefined)
            throw error;
        return {
            kind: 'google_error',
            message: `Bước "${this.name}" gặp lỗi Google ${info.status} (${info.reason})`,
            googleStatus: info.status,
            googleReason: info.reason,
        };
    }
};
exports.GroupStep = GroupStep;
exports.GroupStep = GroupStep = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(directory_client_1.DirectoryClient)),
    __param(1, (0, common_1.Inject)(directory_conflict_checker_1.DirectoryConflictChecker)),
    __metadata("design:paramtypes", [Object, Object])
], GroupStep);
