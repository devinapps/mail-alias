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
exports.LinkedMailboxChecker = exports.linkedMailboxRejected = exports.LINKED_MAILBOX_UNUSABLE = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../../common/config/config.module");
const error_codes_1 = require("../../common/errors/error-codes");
const db_module_1 = require("../../db/db.module");
const directory_client_1 = require("../../google/directory.client");
const google_errors_1 = require("../../google/google-errors");
const google_auth_service_1 = require("../../google/google-auth.service");
const google_flow_1 = require("../../google/google-flow");
const scopes_1 = require("../../google/scopes");
// SPEC-2/R-17, SPEC-2/DF-09, DSN-1/DM-23: hộp thư liên kết của admin chỉ đọc từ cấu hình (google.linked_mailboxes = LINKED_MAILBOXES); lớp này không có
// thao tác ghi nào và không route nào gọi tới việc đặt hay sửa nó.
exports.LINKED_MAILBOX_UNUSABLE = 'LINKED_MAILBOX_UNUSABLE';
// Mỗi lý do kèm cách sửa (SPEC-2/AC-53: "nêu lý do và cách sửa"). Chữ không mang địa chỉ nào.
const MESSAGES = {
    not_configured: {
        why: 'Admin chưa có hộp thư liên kết.',
        fix: 'Nhờ người vận hành đặt hộp thư nhân viên cho admin này trong khóa LINKED_MAILBOXES của cấu hình môi trường rồi khởi động lại ứng dụng.',
    },
    is_probe: {
        why: 'Hộp thư liên kết đang là hộp thư kiểm tra.',
        fix: 'Đổi mục LINKED_MAILBOXES của admin này sang một hộp thư nhân viên khác hộp thư kiểm tra rồi khởi động lại ứng dụng.',
    },
    is_hub: {
        why: 'Hộp thư liên kết đang là hộp thư hub.',
        fix: 'Đổi mục LINKED_MAILBOXES của admin này sang một hộp thư nhân viên không phải hub rồi khởi động lại ứng dụng.',
    },
    is_alias: {
        why: 'Hộp thư liên kết đang là alias.',
        fix: 'Đổi mục LINKED_MAILBOXES của admin này sang hộp thư chính của một nhân viên, không phải alias, rồi khởi động lại ứng dụng.',
    },
    not_staff_mailbox: {
        why: 'Hộp thư liên kết không phải hộp thư nhân viên có trong Google Workspace.',
        fix: 'Sửa mục LINKED_MAILBOXES của admin này thành địa chỉ chính của một hộp thư nhân viên đang có rồi khởi động lại ứng dụng.',
    },
    no_licence: {
        why: 'Hộp thư liên kết không còn licence hoặc đang bị khóa.',
        fix: 'Cấp lại licence và mở khóa hộp thư này trong Google Workspace, hoặc đổi mục LINKED_MAILBOXES sang hộp thư khác.',
    },
    not_impersonable: {
        why: 'Ứng dụng không mạo danh được hộp thư liên kết.',
        fix: 'Kiểm tra domain-wide delegation của service account (scope gửi thư) cho hộp thư này rồi thử lại.',
    },
    directory_unavailable: {
        why: 'Chưa kiểm được hộp thư liên kết vì Google không trả lời.',
        fix: 'Thử lại sau ít phút; nếu vẫn lỗi, kiểm tra tình trạng delegation ở màn hình sức khỏe.',
    },
};
const lower = (value) => value.toLowerCase();
// Lỗi từ chối gửi (SPEC-2/R-17): 409 với mã riêng, details {reason, message, fix}; không bao giờ rơi về địa chỉ hub.
const linkedMailboxRejected = (reason) => new error_codes_1.AppError(exports.LINKED_MAILBOX_UNUSABLE, 409, { reason, message: MESSAGES[reason].why, fix: MESSAGES[reason].fix });
exports.linkedMailboxRejected = linkedMailboxRejected;
let LinkedMailboxChecker = class LinkedMailboxChecker {
    pool;
    directory;
    auth;
    byAdmin;
    probe;
    constructor(config, pool, directory, auth) {
        this.pool = pool;
        this.directory = directory;
        this.auth = auth;
        this.byAdmin = new Map(Object.entries(config.google.linked_mailboxes).map(([admin, mailbox]) => [lower(admin.trim()), mailbox.trim()]));
        this.probe = new Set(config.google.probe_mailboxes.map((address) => lower(address.trim())));
    }
    // Các admin có mục trong cấu hình (cho kiểm lúc khởi động).
    configuredAdmins() {
        return [...this.byAdmin.keys()];
    }
    // SPEC-2/R-17: kiểm hợp lệ, rẻ trước đắt sau; kết quả không đạt luôn có đúng một lý do.
    async check(adminAddress) {
        const mailbox = this.byAdmin.get(lower(adminAddress.trim()));
        if (mailbox === undefined)
            return { ok: false, reason: 'not_configured' };
        const address = lower(mailbox);
        if (this.probe.has(address))
            return { ok: false, reason: 'is_probe' };
        if (await this.exists('SELECT address FROM hub WHERE lower(address) = $1', address))
            return { ok: false, reason: 'is_hub' };
        if (await this.exists("SELECT address FROM account WHERE role = 'alias' AND lower(address) = $1", address))
            return { ok: false, reason: 'is_alias' };
        let user;
        try {
            user = await this.directory.getUser(google_flow_1.GOOGLE_FLOW.linked_mailbox, mailbox);
        }
        catch (error) {
            return { ok: false, reason: error instanceof google_errors_1.GoogleNotFoundError ? 'not_staff_mailbox' : 'directory_unavailable' };
        }
        // Directory nhận cả alias làm khóa: địa chỉ chính khác địa chỉ đã cấu hình nghĩa là cấu hình đang trỏ vào một alias của Google.
        if (lower(user.primaryEmail) !== address)
            return { ok: false, reason: 'is_alias' };
        if (user.isMailboxSetup !== true || user.suspended === true)
            return { ok: false, reason: 'no_licence' };
        // SPEC-2/R-15: cổng mạo danh cấp hộp thư này chỉ trong luồng gửi thông báo; token mới để thấy ngay khi delegation bị gỡ.
        try {
            await this.auth.getAccessToken({ flow: google_flow_1.GOOGLE_FLOW.linked_mailbox, mailbox, scope: scopes_1.GOOGLE_SCOPES.gmail_send, fresh: true });
        }
        catch {
            return { ok: false, reason: 'not_impersonable' };
        }
        return { ok: true, mailbox };
    }
    // Mỗi lần gửi: trả hộp thư dùng để gửi, hoặc ném lỗi 409 nêu lý do và cách sửa.
    async assertSendable(adminAddress) {
        const result = await this.check(adminAddress);
        if (!result.ok)
            throw (0, exports.linkedMailboxRejected)(result.reason);
        return result.mailbox;
    }
    async exists(sql, address) {
        return (await this.pool.query(sql, [address])).rows.length > 0;
    }
};
exports.LinkedMailboxChecker = LinkedMailboxChecker;
exports.LinkedMailboxChecker = LinkedMailboxChecker = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(config_module_1.CONFIG)),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(2, (0, common_1.Inject)(directory_client_1.DirectoryClient)),
    __param(3, (0, common_1.Inject)(google_auth_service_1.GoogleAuthService)),
    __metadata("design:paramtypes", [Object, Object, Object, Object])
], LinkedMailboxChecker);
