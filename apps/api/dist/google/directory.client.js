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
exports.DirectoryClient = exports.DEFAULT_DIRECTORY_PAGE_SIZE = exports.DEFAULT_DIRECTORY_TIMEOUT_MS = exports.DEFAULT_GROUPS_SETTINGS_BASE_URL = exports.DEFAULT_DIRECTORY_BASE_URL = exports.DIRECTORY_CLIENT_OPTIONS = void 0;
const common_1 = require("@nestjs/common");
const google_errors_1 = require("./google-errors");
const google_auth_service_1 = require("./google-auth.service");
const scopes_1 = require("./scopes");
exports.DIRECTORY_CLIENT_OPTIONS = Symbol('DIRECTORY_CLIENT_OPTIONS');
exports.DEFAULT_DIRECTORY_BASE_URL = 'https://admin.googleapis.com';
exports.DEFAULT_GROUPS_SETTINGS_BASE_URL = 'https://www.googleapis.com';
exports.DEFAULT_DIRECTORY_TIMEOUT_MS = 30_000;
// Trang lớn nhất của groups.list và members.list.
exports.DEFAULT_DIRECTORY_PAGE_SIZE = 200;
// Chặn vòng lặp trang vô hạn nếu máy chủ trả nextPageToken mãi.
const MAX_PAGES = 1000;
function pathKey(value) {
    if (typeof value !== 'string' || value.trim() === '')
        throw new RangeError('Google resource key must not be blank');
    // Một đoạn đường dẫn duy nhất: `/`, `?`, `..` trong khóa không đổi được đích của lời gọi.
    return encodeURIComponent(value);
}
// DSN-1/CMP-05, DSN-1/IC-03: client Directory API và Groups Settings API. Mọi lời gọi mạo danh quản trị viên directory của cấu hình, qua
// GoogleAuthService (cổng mạo danh chạy ở MỖI lần xin token); client không giữ token, không cache, không log. Scope theo thao tác:
// users.get và đọc users.aliases dùng directory_user_readonly, ghi alias và đổi primaryEmail dùng directory_user, groups và members dùng directory_group, settings dùng groups_settings.
// Client không phân loại lỗi hub (DSN-1/RZ-87) và không tự đọc lại (đọc lại có hạn 10 phút là việc của DSN-1/RZ-27).
let DirectoryClient = class DirectoryClient {
    directoryAdmin;
    baseUrl;
    settingsBaseUrl;
    pageSize;
    transport;
    constructor(auth, options) {
        if (options === undefined || typeof options.directoryAdmin !== 'string' || options.directoryAdmin.trim() === '') {
            throw new Error('DirectoryClient: directoryAdmin là bắt buộc và không được để trống');
        }
        this.directoryAdmin = options.directoryAdmin.trim();
        this.baseUrl = options.baseUrl ?? exports.DEFAULT_DIRECTORY_BASE_URL;
        this.settingsBaseUrl = options.groupsSettingsBaseUrl ?? exports.DEFAULT_GROUPS_SETTINGS_BASE_URL;
        this.pageSize = options.pageSize ?? exports.DEFAULT_DIRECTORY_PAGE_SIZE;
        const timeoutMs = options.timeoutMs ?? exports.DEFAULT_DIRECTORY_TIMEOUT_MS;
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
            throw new Error('DirectoryClient: timeoutMs must be a positive number');
        if (!Number.isInteger(this.pageSize) || this.pageSize < 1)
            throw new Error('DirectoryClient: pageSize must be a positive integer');
        this.transport = { auth, doFetch: options.fetch ?? fetch, timeoutMs };
    }
    // ---- users
    // Các hàm công khai đều async: khóa rỗng hay thiếu điều kiện thành lời hứa bị từ chối chứ không ném đồng bộ.
    // userKey là địa chỉ chính, alias hoặc id; Google nhận cả alias nên tra được "địa chỉ này có chủ không" (DSN-1/RZ-24).
    async getUser(flow, userKey) {
        return this.get(flow, scopes_1.GOOGLE_SCOPES.directory_user_readonly, `users/${pathKey(userKey)}`);
    }
    async listUserAliases(flow, userKey) {
        const body = await this.get(flow, scopes_1.GOOGLE_SCOPES.directory_user_readonly, `users/${pathKey(userKey)}/aliases`);
        return body.aliases ?? [];
    }
    // Ghi user dùng scope directory_user (owner xác nhận 2026-10-31).
    async insertUserAlias(flow, userKey, alias) {
        pathKey(alias);
        return this.send(flow, scopes_1.GOOGLE_SCOPES.directory_user, 'POST', `users/${pathKey(userKey)}/aliases`, { alias });
    }
    async deleteUserAlias(flow, userKey, alias) {
        await this.remove(flow, scopes_1.GOOGLE_SCOPES.directory_user, `users/${pathKey(userKey)}/aliases/${pathKey(alias)}`);
    }
    // users.update đổi primaryEmail (SPEC-2/R-18, DSN-1/RZ-39); Google giữ địa chỉ cũ làm alias của user, người gọi tự đọc lại và gỡ.
    async updateUserPrimaryEmail(flow, userKey, primaryEmail) {
        pathKey(primaryEmail);
        return this.send(flow, scopes_1.GOOGLE_SCOPES.directory_user, 'PUT', `users/${pathKey(userKey)}`, { primaryEmail });
    }
    // users.delete (SPEC-2/R-09, DSN-1/RZ-30): gỡ tài khoản Google liên kết của một địa chỉ; scope directory_user như các thao tác ghi user khác.
    async deleteUser(flow, userKey) {
        await this.remove(flow, scopes_1.GOOGLE_SCOPES.directory_user, `users/${pathKey(userKey)}`);
    }
    // ---- groups
    async getGroup(flow, groupKey) {
        return this.get(flow, scopes_1.GOOGLE_SCOPES.directory_group, `groups/${pathKey(groupKey)}`);
    }
    async insertGroup(flow, group) {
        return this.send(flow, scopes_1.GOOGLE_SCOPES.directory_group, 'POST', 'groups', { email: group.email, name: group.name });
    }
    async deleteGroup(flow, groupKey) {
        await this.remove(flow, scopes_1.GOOGLE_SCOPES.directory_group, `groups/${pathKey(groupKey)}`);
    }
    // Đọc đủ mọi trang. Cần `userKey` hoặc `domain`.
    async listGroups(flow, options) {
        if (options.userKey === undefined && options.domain === undefined)
            throw new RangeError('groups.list needs userKey or domain');
        const query = { ...(options.userKey === undefined ? {} : { userKey: options.userKey }), ...(options.domain === undefined ? {} : { domain: options.domain }) };
        return this.listAll(flow, 'groups', query, 'groups');
    }
    // ---- members
    async listMembers(flow, groupKey) {
        return this.listAll(flow, `groups/${pathKey(groupKey)}/members`, {}, 'members');
    }
    async insertMember(flow, groupKey, member) {
        return this.send(flow, scopes_1.GOOGLE_SCOPES.directory_group, 'POST', `groups/${pathKey(groupKey)}/members`, { email: member.email, role: member.role ?? 'MEMBER' });
    }
    async deleteMember(flow, groupKey, memberKey) {
        await this.remove(flow, scopes_1.GOOGLE_SCOPES.directory_group, `groups/${pathKey(groupKey)}/members/${pathKey(memberKey)}`);
    }
    // ---- Groups Settings (apps.groups.settings); alt=json vì mặc định API này trả Atom.
    async getGroupSettings(flow, groupEmail) {
        return this.call(flow, scopes_1.GOOGLE_SCOPES.groups_settings, `${this.settingsBaseUrl}/groups/v1/groups/${pathKey(groupEmail)}?alt=json`, { method: 'GET' });
    }
    async updateGroupSettings(flow, groupEmail, settings) {
        return this.call(flow, scopes_1.GOOGLE_SCOPES.groups_settings, `${this.settingsBaseUrl}/groups/v1/groups/${pathKey(groupEmail)}?alt=json`, { method: 'PUT', body: settings });
    }
    // ----
    url(path, query = {}) {
        const params = new URLSearchParams(query);
        const text = params.toString();
        return `${this.baseUrl}/admin/directory/v1/${path}${text === '' ? '' : `?${text}`}`;
    }
    get(flow, scope, path) {
        return this.call(flow, scope, this.url(path), { method: 'GET' });
    }
    send(flow, scope, method, path, body) {
        return this.call(flow, scope, this.url(path), { method, body });
    }
    async remove(flow, scope, path) {
        await (0, google_errors_1.callGoogleJson)(this.transport, { access: { flow, mailbox: this.directoryAdmin, scope }, url: this.url(path), method: 'DELETE' }, { allowEmpty: true });
    }
    call(flow, scope, url, init) {
        return (0, google_errors_1.callGoogleJson)(this.transport, { access: { flow, mailbox: this.directoryAdmin, scope }, url, method: init.method, body: init.body }, {});
    }
    async listAll(flow, path, query, field) {
        const items = [];
        let pageToken;
        for (let page = 0; page < MAX_PAGES; page += 1) {
            const body = await this.call(flow, scopes_1.GOOGLE_SCOPES.directory_group, this.url(path, { ...query, maxResults: String(this.pageSize), ...(pageToken === undefined ? {} : { pageToken }) }), { method: 'GET' });
            const pageItems = body[field];
            if (Array.isArray(pageItems))
                items.push(...pageItems);
            pageToken = typeof body.nextPageToken === 'string' && body.nextPageToken !== '' ? body.nextPageToken : undefined;
            if (pageToken === undefined)
                return items;
        }
        throw new RangeError('Google list returned too many pages');
    }
};
exports.DirectoryClient = DirectoryClient;
exports.DirectoryClient = DirectoryClient = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(google_auth_service_1.GoogleAuthService)),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(exports.DIRECTORY_CLIENT_OPTIONS)),
    __metadata("design:paramtypes", [Object, Object])
], DirectoryClient);
