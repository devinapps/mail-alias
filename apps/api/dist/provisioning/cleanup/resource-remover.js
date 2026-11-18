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
exports.ResourceRemover = exports.READ_BACK_CLOCK = exports.LINKED_ACCOUNT_DELETER = void 0;
const common_1 = require("@nestjs/common");
const directory_client_1 = require("../../google/directory.client");
const gmail_client_1 = require("../../google/gmail.client");
const read_back_1 = require("../../google/read-back");
const resource_lister_1 = require("./resource-lister");
exports.LINKED_ACCOUNT_DELETER = Symbol('LINKED_ACCOUNT_DELETER');
exports.READ_BACK_CLOCK = Symbol('READ_BACK_CLOCK');
const isNotFound = (error) => (0, read_back_1.googleErrorInfo)(error)?.status === 404;
// Bỏ qua 404: tài nguyên đã mất trước lệnh gỡ thì mục tiêu đã đạt.
const ignoreNotFound = async (remove) => {
    try {
        await remove();
    }
    catch (error) {
        if (!isNotFound(error))
            throw error;
    }
};
// `exists` hỏi Google tài nguyên còn không; 404 là đã mất. Kết quả là điều `ReadBackStep.read` cần: true khi đã mất.
const gone = (exists) => async () => {
    try {
        return !(await exists());
    }
    catch (error) {
        if (isNotFound(error))
            return true;
        throw error;
    }
};
let ResourceRemover = class ResourceRemover {
    directory;
    sendAs;
    linkedAccounts;
    clock;
    constructor(directory, sendAs, linkedAccounts, clock = read_back_1.systemClock) {
        this.directory = directory;
        this.sendAs = sendAs;
        this.linkedAccounts = linkedAccounts;
        this.clock = clock;
    }
    // Trả phần còn sót: tài nguyên chưa xác nhận mất, cộng tài nguyên lister chưa hỏi được. Rỗng nghĩa là cleanup_ok.
    async removeAll(flow, listing) {
        const leftovers = [...listing.unverified];
        for (const resource of listing.resources) {
            try {
                await (0, read_back_1.confirmWithReadBack)(this.step(flow, resource), this.clock.now(), { clock: this.clock });
            }
            catch (error) {
                leftovers.push({ ...resource, lastError: (0, resource_lister_1.describeCleanupError)(error) });
            }
        }
        return leftovers;
    }
    step(flow, item) {
        const name = `${item.resource} ${item.detail}`;
        const { address } = item;
        const hub = item.hub ?? '';
        switch (item.resource) {
            case 'group':
                return {
                    name,
                    write: () => ignoreNotFound(() => this.directory.deleteGroup(flow, address)),
                    read: gone(async () => (await this.directory.getGroup(flow, address)).email.toLowerCase() === address),
                };
            case 'plain_alias':
                return {
                    name,
                    write: () => ignoreNotFound(() => this.directory.deleteUserAlias(flow, hub, address)),
                    read: gone(async () => (await this.directory.listUserAliases(flow, hub)).some((entry) => entry.alias.toLowerCase() === address)),
                };
            case 'send_as':
                return {
                    name,
                    write: () => ignoreNotFound(() => this.sendAs.deleteSendAs({ flow, mailbox: hub }, address)),
                    read: gone(async () => {
                        await this.sendAs.getSendAs({ flow, mailbox: hub }, address);
                        return true;
                    }),
                };
            case 'linked_google_account':
                return {
                    name,
                    write: () => ignoreNotFound(() => this.linkedAccounts.deleteUser(flow, address)),
                    read: gone(async () => (await this.directory.getUser(flow, address)).primaryEmail.toLowerCase() === address),
                };
        }
    }
};
exports.ResourceRemover = ResourceRemover;
exports.ResourceRemover = ResourceRemover = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(directory_client_1.DirectoryClient)),
    __param(1, (0, common_1.Inject)(gmail_client_1.GmailSendAsClient)),
    __param(2, (0, common_1.Inject)(exports.LINKED_ACCOUNT_DELETER)),
    __param(3, (0, common_1.Optional)()),
    __param(3, (0, common_1.Inject)(exports.READ_BACK_CLOCK)),
    __metadata("design:paramtypes", [Object, Object, Object, Object])
], ResourceRemover);
