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
exports.LinkedMailboxStartup = exports.LINKED_MAILBOX_LOGGER = void 0;
const common_1 = require("@nestjs/common");
const logger_1 = require("../../common/logging/logger");
const linked_mailbox_checker_1 = require("./linked-mailbox.checker");
exports.LINKED_MAILBOX_LOGGER = Symbol('LINKED_MAILBOX_LOGGER');
// SPEC-2/R-17, SPEC-2/DF-09: lúc khởi động kiểm mọi hộp thư liên kết trong cấu hình và báo mục không đạt qua log. Không bao giờ làm sập khởi động
// (việc từ chối là của lần gửi) và không chặn nó: kiểm chạy nền.
let LinkedMailboxStartup = class LinkedMailboxStartup {
    checker;
    logger;
    constructor(checker, logger) {
        this.checker = checker;
        this.logger = logger ?? (0, logger_1.createLogger)().child({ component: 'linked-mailbox' });
    }
    onApplicationBootstrap() {
        void this.run();
    }
    async run() {
        for (const admin of this.checker.configuredAdmins()) {
            let reason;
            try {
                const result = await this.checker.check(admin);
                if (!result.ok)
                    reason = result.reason;
            }
            catch {
                reason = 'check_failed';
            }
            if (reason !== undefined)
                this.logger.warn({ admin, reason }, 'Linked mailbox failed validation; announcements from this admin will be refused');
        }
    }
};
exports.LinkedMailboxStartup = LinkedMailboxStartup;
exports.LinkedMailboxStartup = LinkedMailboxStartup = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(linked_mailbox_checker_1.LinkedMailboxChecker)),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(exports.LINKED_MAILBOX_LOGGER)),
    __metadata("design:paramtypes", [linked_mailbox_checker_1.LinkedMailboxChecker, Object])
], LinkedMailboxStartup);
