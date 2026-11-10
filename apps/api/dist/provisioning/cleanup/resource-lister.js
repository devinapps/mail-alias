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
exports.ResourceLister = exports.describeCleanupError = void 0;
const common_1 = require("@nestjs/common");
const directory_client_1 = require("../../google/directory.client");
const gmail_mail_client_1 = require("../../google/gmail-mail.client");
const read_back_1 = require("../../google/read-back");
const describeCleanupError = (error) => {
    const info = (0, read_back_1.googleErrorInfo)(error);
    if (info !== undefined)
        return `Google ${info.status} ${info.reason}`;
    // Thông điệp của lỗi hết hạn đọc lại do app dựng (tên bước và số giây), không chứa dữ liệu của Google.
    if (error instanceof read_back_1.ReadBackTimeoutError)
        return error.message;
    return error instanceof Error ? error.name : 'error';
};
exports.describeCleanupError = describeCleanupError;
const isNotFound = (error) => (0, read_back_1.googleErrorInfo)(error)?.status === 404;
let ResourceLister = class ResourceLister {
    directory;
    mail;
    constructor(directory, mail) {
        this.directory = directory;
        this.mail = mail;
    }
    // Thứ tự cố định: group, plain alias theo thứ tự hub, send-as, tài khoản liên kết.
    async list(request) {
        const address = request.address.trim().toLowerCase();
        const listing = { resources: [], unverified: [] };
        const { flow } = request;
        await this.probe(listing, { resource: 'group', detail: address, address }, async () => {
            const group = await this.directory.getGroup(flow, address);
            // Group nhận cả alias của group làm khóa: chỉ tính group mang đúng địa chỉ này, không gỡ nhầm group khác.
            return group.email.toLowerCase() === address;
        });
        for (const hub of request.hubs) {
            await this.probe(listing, { resource: 'plain_alias', detail: `${hub}/${address}`, address, hub }, async () => (await this.directory.listUserAliases(flow, hub)).some((entry) => entry.alias.toLowerCase() === address));
        }
        if (request.aliasHub !== undefined) {
            const hub = request.aliasHub;
            await this.probe(listing, { resource: 'send_as', detail: `${hub}/${address}`, address, hub }, async () => (await this.mail.listSendAs({ flow, mailbox: hub })).some((entry) => entry.sendAsEmail.toLowerCase() === address));
        }
        await this.probe(listing, { resource: 'linked_google_account', detail: address, address }, async () => {
            // users.get nhận cả alias làm khóa: user tìm ra bằng alias của hub có địa chỉ chính khác nên không phải tài khoản liên kết.
            const user = await this.directory.getUser(flow, address);
            return user.primaryEmail.toLowerCase() === address;
        });
        return listing;
    }
    // `exists` hỏi Google; 404 nghĩa là không có, lỗi khác nghĩa là chưa biết.
    async probe(listing, resource, exists) {
        try {
            if (await exists())
                listing.resources.push(resource);
        }
        catch (error) {
            if (isNotFound(error))
                return;
            listing.unverified.push({ ...resource, lastError: (0, exports.describeCleanupError)(error) });
        }
    }
};
exports.ResourceLister = ResourceLister;
exports.ResourceLister = ResourceLister = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(directory_client_1.DirectoryClient)),
    __param(1, (0, common_1.Inject)(gmail_mail_client_1.GmailMailClient)),
    __metadata("design:paramtypes", [Object, Object])
], ResourceLister);
