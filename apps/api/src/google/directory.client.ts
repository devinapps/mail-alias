import { Inject, Injectable, Optional } from '@nestjs/common';
import { callGoogleJson, type GoogleTransport } from './google-errors';
import { GoogleAuthService } from './google-auth.service';
import type { GoogleFlow } from './google-flow';
import { GOOGLE_SCOPES, type GoogleScope } from './scopes';

export const DIRECTORY_CLIENT_OPTIONS = Symbol('DIRECTORY_CLIENT_OPTIONS');

export const DEFAULT_DIRECTORY_BASE_URL = 'https://admin.googleapis.com';
export const DEFAULT_GROUPS_SETTINGS_BASE_URL = 'https://www.googleapis.com';
export const DEFAULT_DIRECTORY_TIMEOUT_MS = 30_000;
// Trang lớn nhất của groups.list và members.list.
export const DEFAULT_DIRECTORY_PAGE_SIZE = 200;
// Chặn vòng lặp trang vô hạn nếu máy chủ trả nextPageToken mãi.
const MAX_PAGES = 1000;

export interface DirectoryClientOptions {
  // Quản trị viên directory của cấu hình môi trường: Directory API luôn mạo danh người này (SPEC-2/R-15). Địa chỉ của hộp thư không do
  // người gọi chọn, nên lời gọi Directory không thể đi dưới một hộp thư khác; cổng mạo danh vẫn xét địa chỉ này ở MỖI lời gọi.
  directoryAdmin: string;
  // Ghi đè được chỉ để test với máy chủ Google giả cục bộ.
  baseUrl?: string;
  groupsSettingsBaseUrl?: string;
  timeoutMs?: number;
  pageSize?: number;
  fetch?: typeof fetch;
}

export interface DirectoryUser {
  id: string;
  primaryEmail: string;
  isAdmin?: boolean;
  // Cờ của Directory cho biết user đã có hộp thư (licence Gmail); client không diễn giải, người gọi quyết (SPEC-2/R-13).
  isMailboxSetup?: boolean;
  suspended?: boolean;
}

export interface DirectoryUserAlias {
  alias: string;
  primaryEmail: string;
}

export interface DirectoryGroup {
  id: string;
  email: string;
  name?: string;
}

export interface DirectoryMember {
  id?: string;
  email: string;
  role: string;
  type?: string;
  status?: string;
}

// Các trường Groups Settings là chuỗi ('true', 'ANYONE_CAN_POST', ...); chỉ liệt kê trường SPEC-2/R-05 dùng, Google có thể trả thêm.
export interface GroupSettings {
  whoCanPostMessage?: string;
  whoCanJoin?: string;
  allowExternalMembers?: string;
  messageModerationLevel?: string;
  isArchived?: string;
  [field: string]: string | undefined;
}

export interface GroupListOptions {
  // Nhóm mà user này là thành viên (SPEC-2/R-12: tải của hub = số group có hub là thành viên).
  userKey?: string;
  domain?: string;
}

function pathKey(value: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new RangeError('Google resource key must not be blank');
  // Một đoạn đường dẫn duy nhất: `/`, `?`, `..` trong khóa không đổi được đích của lời gọi.
  return encodeURIComponent(value);
}

// DSN-1/CMP-05, DSN-1/IC-03: client Directory API và Groups Settings API. Mọi lời gọi mạo danh quản trị viên directory của cấu hình, qua
// GoogleAuthService (cổng mạo danh chạy ở MỖI lần xin token); client không giữ token, không cache, không log. Scope theo thao tác:
// users.get và đọc users.aliases dùng directory_user_readonly, ghi alias và đổi primaryEmail dùng directory_user, groups và members dùng directory_group, settings dùng groups_settings.
// Client không phân loại lỗi hub (DSN-1/RZ-87) và không tự đọc lại (đọc lại có hạn 10 phút là việc của DSN-1/RZ-27).
@Injectable()
export class DirectoryClient {
  private readonly directoryAdmin: string;
  private readonly baseUrl: string;
  private readonly settingsBaseUrl: string;
  private readonly pageSize: number;
  private readonly transport: GoogleTransport;

  constructor(
    @Inject(GoogleAuthService) auth: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(DIRECTORY_CLIENT_OPTIONS) options?: DirectoryClientOptions,
  ) {
    if (options === undefined || typeof options.directoryAdmin !== 'string' || options.directoryAdmin.trim() === '') {
      throw new Error('DirectoryClient: directoryAdmin là bắt buộc và không được để trống');
    }
    this.directoryAdmin = options.directoryAdmin.trim();
    this.baseUrl = options.baseUrl ?? DEFAULT_DIRECTORY_BASE_URL;
    this.settingsBaseUrl = options.groupsSettingsBaseUrl ?? DEFAULT_GROUPS_SETTINGS_BASE_URL;
    this.pageSize = options.pageSize ?? DEFAULT_DIRECTORY_PAGE_SIZE;
    const timeoutMs = options.timeoutMs ?? DEFAULT_DIRECTORY_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('DirectoryClient: timeoutMs must be a positive number');
    if (!Number.isInteger(this.pageSize) || this.pageSize < 1) throw new Error('DirectoryClient: pageSize must be a positive integer');
    this.transport = { auth, doFetch: options.fetch ?? fetch, timeoutMs };
  }

  // ---- users

  // Các hàm công khai đều async: khóa rỗng hay thiếu điều kiện thành lời hứa bị từ chối chứ không ném đồng bộ.
  // userKey là địa chỉ chính, alias hoặc id; Google nhận cả alias nên tra được "địa chỉ này có chủ không" (DSN-1/RZ-24).
  async getUser(flow: GoogleFlow, userKey: string): Promise<DirectoryUser> {
    return this.get(flow, GOOGLE_SCOPES.directory_user_readonly, `users/${pathKey(userKey)}`);
  }

  async listUserAliases(flow: GoogleFlow, userKey: string): Promise<DirectoryUserAlias[]> {
    const body = await this.get<{ aliases?: DirectoryUserAlias[] }>(flow, GOOGLE_SCOPES.directory_user_readonly, `users/${pathKey(userKey)}/aliases`);
    return body.aliases ?? [];
  }

  // Ghi user dùng scope directory_user (owner xác nhận 2026-10-31).
  async insertUserAlias(flow: GoogleFlow, userKey: string, alias: string): Promise<DirectoryUserAlias> {
    pathKey(alias);
    return this.send(flow, GOOGLE_SCOPES.directory_user, 'POST', `users/${pathKey(userKey)}/aliases`, { alias });
  }

  async deleteUserAlias(flow: GoogleFlow, userKey: string, alias: string): Promise<void> {
    await this.remove(flow, GOOGLE_SCOPES.directory_user, `users/${pathKey(userKey)}/aliases/${pathKey(alias)}`);
  }

  // users.update đổi primaryEmail (SPEC-2/R-18, DSN-1/RZ-39); Google giữ địa chỉ cũ làm alias của user, người gọi tự đọc lại và gỡ.
  async updateUserPrimaryEmail(flow: GoogleFlow, userKey: string, primaryEmail: string): Promise<DirectoryUser> {
    pathKey(primaryEmail);
    return this.send(flow, GOOGLE_SCOPES.directory_user, 'PUT', `users/${pathKey(userKey)}`, { primaryEmail });
  }
  // SPEC-3/R-32, DSN-1/RZ-76: users.insert tạo tài khoản mới mang địa chỉ alias, mỗi trường tên cắt còn 60 ký tự theo giới hạn của Directory.
  // Mật khẩu chỉ đi trong thân yêu cầu: client không lưu nó, không ghi log và không trả nó cho người gọi
  // mật khẩu chỉ đi trong thân yêu cầu, client không lưu, không log, và không trả lại cho người gọi.
  async insertUser(
    flow: GoogleFlow,
    user: { primaryEmail: string; name: { givenName: string; familyName: string }; password: string; changePasswordAtNextLogin: boolean },
  ): Promise<DirectoryUser> {
    pathKey(user.primaryEmail);
    const name = { givenName: [...user.name.givenName].slice(0, 60).join(''), familyName: [...user.name.familyName].slice(0, 60).join('') };
    const created = await this.send<DirectoryUser & { password?: unknown }>(flow, GOOGLE_SCOPES.directory_user, 'POST', 'users', {
      primaryEmail: user.primaryEmail,
      name,
      password: user.password,
      changePasswordAtNextLogin: user.changePasswordAtNextLogin,
    });
    const { password: _password, ...rest } = created;
    return rest;
  }

  // users.delete (SPEC-2/R-09, DSN-1/RZ-30): gỡ tài khoản Google liên kết của một địa chỉ; scope directory_user như các thao tác ghi user khác.
  async deleteUser(flow: GoogleFlow, userKey: string): Promise<void> {
    await this.remove(flow, GOOGLE_SCOPES.directory_user, `users/${pathKey(userKey)}`);
  }

  // ---- groups

  async getGroup(flow: GoogleFlow, groupKey: string): Promise<DirectoryGroup> {
    return this.get(flow, GOOGLE_SCOPES.directory_group, `groups/${pathKey(groupKey)}`);
  }

  async insertGroup(flow: GoogleFlow, group: { email: string; name: string }): Promise<DirectoryGroup> {
    return this.send(flow, GOOGLE_SCOPES.directory_group, 'POST', 'groups', { email: group.email, name: group.name });
  }

  async deleteGroup(flow: GoogleFlow, groupKey: string): Promise<void> {
    await this.remove(flow, GOOGLE_SCOPES.directory_group, `groups/${pathKey(groupKey)}`);
  }

  // Đọc đủ mọi trang. Cần `userKey` hoặc `domain`.
  async listGroups(flow: GoogleFlow, options: GroupListOptions): Promise<DirectoryGroup[]> {
    if (options.userKey === undefined && options.domain === undefined) throw new RangeError('groups.list needs userKey or domain');
    const query = { ...(options.userKey === undefined ? {} : { userKey: options.userKey }), ...(options.domain === undefined ? {} : { domain: options.domain }) };
    return this.listAll(flow, 'groups', query, 'groups');
  }

  // ---- members

  async listMembers(flow: GoogleFlow, groupKey: string): Promise<DirectoryMember[]> {
    return this.listAll(flow, `groups/${pathKey(groupKey)}/members`, {}, 'members');
  }

  async insertMember(flow: GoogleFlow, groupKey: string, member: { email: string; role?: string }): Promise<DirectoryMember> {
    return this.send(flow, GOOGLE_SCOPES.directory_group, 'POST', `groups/${pathKey(groupKey)}/members`, { email: member.email, role: member.role ?? 'MEMBER' });
  }

  async deleteMember(flow: GoogleFlow, groupKey: string, memberKey: string): Promise<void> {
    await this.remove(flow, GOOGLE_SCOPES.directory_group, `groups/${pathKey(groupKey)}/members/${pathKey(memberKey)}`);
  }

  // ---- Groups Settings (apps.groups.settings); alt=json vì mặc định API này trả Atom.

  async getGroupSettings(flow: GoogleFlow, groupEmail: string): Promise<GroupSettings> {
    return this.call(flow, GOOGLE_SCOPES.groups_settings, `${this.settingsBaseUrl}/groups/v1/groups/${pathKey(groupEmail)}?alt=json`, { method: 'GET' });
  }

  async updateGroupSettings(flow: GoogleFlow, groupEmail: string, settings: GroupSettings): Promise<GroupSettings> {
    return this.call(flow, GOOGLE_SCOPES.groups_settings, `${this.settingsBaseUrl}/groups/v1/groups/${pathKey(groupEmail)}?alt=json`, { method: 'PUT', body: settings });
  }

  // ----

  private url(path: string, query: Record<string, string> = {}): string {
    const params = new URLSearchParams(query);
    const text = params.toString();
    return `${this.baseUrl}/admin/directory/v1/${path}${text === '' ? '' : `?${text}`}`;
  }

  private get<T>(flow: GoogleFlow, scope: GoogleScope, path: string): Promise<T> {
    return this.call(flow, scope, this.url(path), { method: 'GET' });
  }

  private send<T>(flow: GoogleFlow, scope: GoogleScope, method: string, path: string, body: unknown): Promise<T> {
    return this.call(flow, scope, this.url(path), { method, body });
  }

  private async remove(flow: GoogleFlow, scope: GoogleScope, path: string): Promise<void> {
    await callGoogleJson(
      this.transport,
      { access: { flow, mailbox: this.directoryAdmin, scope }, url: this.url(path), method: 'DELETE' },
      { allowEmpty: true },
    );
  }

  private call<T>(flow: GoogleFlow, scope: GoogleScope, url: string, init: { method: string; body?: unknown }): Promise<T> {
    return callGoogleJson<T>(this.transport, { access: { flow, mailbox: this.directoryAdmin, scope }, url, method: init.method, body: init.body }, {});
  }

  private async listAll<T>(flow: GoogleFlow, path: string, query: Record<string, string>, field: string): Promise<T[]> {
    const items: T[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const body = await this.call<Record<string, unknown>>(
        flow,
        GOOGLE_SCOPES.directory_group,
        this.url(path, { ...query, maxResults: String(this.pageSize), ...(pageToken === undefined ? {} : { pageToken }) }),
        { method: 'GET' },
      );
      const pageItems = body[field];
      if (Array.isArray(pageItems)) items.push(...(pageItems as T[]));
      pageToken = typeof body.nextPageToken === 'string' && body.nextPageToken !== '' ? body.nextPageToken : undefined;
      if (pageToken === undefined) return items;
    }
    throw new RangeError('Google list returned too many pages');
  }
}
