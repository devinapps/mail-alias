import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FailureStep } from './fake-gmail';

// PLAN-3/TK-06, DSN-1/CMP-05: máy chủ Google giả qua HTTP thật cho test của PLAN-3 (Directory, Groups Settings, Gmail send-as).
// Dùng chung với fake-gmail.ts của PLAN-4: cùng dạng `failNext`, `callCount`, `calls`, `reset`, và cùng dạng lỗi `{ error: { code, message, errors } }`.
// Chọn có chủ ý (ghi lại để task sau không ngạc nhiên):
//  - đếm lời gọi: mọi yêu cầu tới máy chủ đều vào `calls`, kể cả yêu cầu lỗi; yêu cầu bị cổng mạo danh chặn không bao giờ tới đây.
//  - đồng hồ giả lập: `FakeClock` không chạy theo giờ thật, test tự `advance`. Máy chủ lan truyền thay đổi chậm: một lần ghi chỉ hiện
//    ra với lời gọi ĐỌC sau `propagationMs` của đồng hồ giả lập, còn lời gọi GHI kiểm trùng theo trạng thái đã tính mọi lần ghi
//    (insert trùng vẫn 409 dù đọc chưa thấy). Đây là cách giả lập "đọc lại tới khi có hiệu lực" của SPEC-2/R-06.
//  - settings của group: PUT trộn các trường gửi lên vào settings hiện có (Google thật thay cả bản ghi, bản giả đủ cho test của hai bên).
//  - users.update chỉ hiểu primaryEmail: địa chỉ cũ thành alias của user (như Google), địa chỉ mới trùng địa chỉ có chủ thì 409.
//  - thiếu Authorization thì 401; `me` của Gmail đi theo token gán cho hộp thư, không có thì dùng hộp thư duy nhất.

export type FakeGoogleOperation =
  | 'users.get'
  | 'users.insert'
  | 'users.update'
  | 'users.delete'
  | 'users.aliases.insert'
  | 'users.aliases.delete'
  | 'users.aliases.list'
  | 'groups.get'
  | 'groups.insert'
  | 'groups.delete'
  | 'groups.list'
  | 'members.list'
  | 'members.insert'
  | 'members.delete'
  | 'groupssettings.get'
  | 'groupssettings.update'
  | 'sendAs.list'
  | 'sendAs.get'
  | 'sendAs.create'
  | 'sendAs.delete'
  | 'unknown';

export interface FakeGoogleCall {
  operation: FakeGoogleOperation;
  method: string;
  // Đường dẫn kèm query như client gửi.
  path: string;
  authorization: string | undefined;
  status: number;
  // Thân yêu cầu đã phân tích JSON (nếu có).
  body?: unknown;
}

// Đồng hồ giả lập: bắt đầu ở một mốc cố định, chỉ nhích khi test gọi advance.
export class FakeClock {
  private current: number;

  constructor(start: number = Date.UTC(2026, 0, 1)) {
    this.current = start;
  }

  readonly now = (): number => this.current;

  advance(ms: number): void {
    this.current += ms;
  }
}

export interface FakeUserInput {
  id?: string;
  isAdmin?: boolean;
  // Cờ Directory cho biết tài khoản đã có hộp thư (licence Gmail).
  isMailboxSetup?: boolean;
  suspended?: boolean;
}

export interface FakeSendAsEntry {
  sendAsEmail: string;
  displayName?: string;
  verificationStatus?: string;
}

export const DEFAULT_GROUP_SETTINGS: Readonly<Record<string, string>> = Object.freeze({
  whoCanJoin: 'CAN_REQUEST_TO_JOIN',
  whoCanPostMessage: 'ALL_IN_DOMAIN_CAN_POST',
  allowExternalMembers: 'false',
  messageModerationLevel: 'MODERATE_NONE',
  isArchived: 'false',
});

interface Entry<T> {
  value: T;
  // Từ mốc này lời gọi đọc mới thấy.
  visibleAt: number;
  // Đã bị xóa (lời gọi ghi thấy ngay); lời gọi đọc còn thấy tới mốc này.
  removedAt?: number;
}

interface UserRecord {
  id: string;
  // Địa chỉ chính theo thời điểm hiện ra với lời gọi đọc (users.update đổi địa chỉ chính chậm như mọi lần ghi khác).
  primaries: { at: number; email: string }[];
  isAdmin: boolean;
  isMailboxSetup: boolean;
  suspended: boolean;
  aliases: Entry<string>[];
}

interface GroupRecord {
  id: string;
  email: string;
  name: string;
  visibleAt: number;
  removedAt?: number;
  members: Map<string, Entry<{ id: string; email: string; role: string }>>;
  settings: { at: number; values: Record<string, string> }[];
}

interface MailboxRecord {
  address: string;
  token?: string;
  sendAs: Map<string, Entry<FakeSendAsEntry>>;
}

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

const ERROR_DEFAULTS: Record<number, { status: string; reason: string; domain: string; message: string }> = {
  400: { status: 'INVALID_ARGUMENT', reason: 'invalid', domain: 'global', message: 'Invalid Input' },
  401: { status: 'UNAUTHENTICATED', reason: 'authError', domain: 'global', message: 'Invalid Credentials' },
  403: { status: 'PERMISSION_DENIED', reason: 'forbidden', domain: 'global', message: 'Not Authorized to access this resource/api' },
  404: { status: 'NOT_FOUND', reason: 'notFound', domain: 'global', message: 'Resource Not Found' },
  409: { status: 'ALREADY_EXISTS', reason: 'duplicate', domain: 'global', message: 'Entity already exists.' },
  429: { status: 'RESOURCE_EXHAUSTED', reason: 'rateLimitExceeded', domain: 'usageLimits', message: 'Rate Limit Exceeded' },
  500: { status: 'INTERNAL', reason: 'backendError', domain: 'global', message: 'Backend Error' },
  503: { status: 'UNAVAILABLE', reason: 'backendError', domain: 'global', message: 'Backend Error' },
};

function errorReply(status: number, overrides: { reason?: string; message?: string; retryAfterSeconds?: number } = {}): Reply {
  const defaults = ERROR_DEFAULTS[status] ?? ERROR_DEFAULTS[status >= 500 ? 500 : 400]!;
  const message = overrides.message ?? defaults.message;
  const reason = overrides.reason ?? defaults.reason;
  return {
    status,
    body: { error: { code: status, message, errors: [{ message, domain: defaults.domain, reason }], status: defaults.status } },
    headers: overrides.retryAfterSeconds === undefined ? undefined : { 'retry-after': String(overrides.retryAfterSeconds) },
  };
}

const lower = (value: string): string => value.toLowerCase();
// Mốc "mọi lần ghi đã hiện ra": lời gọi ghi và hàm seed xét trạng thái này.
const LATEST = Number.MAX_SAFE_INTEGER;
const primaryAt = (user: UserRecord, now: number): string => [...user.primaries].reverse().find((entry) => entry.at <= now)!.email;
const visibleTo = (entry: Entry<unknown>, now: number): boolean => entry.visibleAt <= now && (entry.removedAt === undefined || entry.removedAt > now);

// Phân trang theo vị trí: pageToken là vị trí bắt đầu của trang kế.
function paginate<T>(items: T[], params: URLSearchParams): { page: T[]; nextPageToken?: string } {
  const size = Number(params.get('maxResults') ?? 200);
  const offset = Number(params.get('pageToken') ?? 0);
  return { page: items.slice(offset, offset + size), ...(offset + size < items.length ? { nextPageToken: String(offset + size) } : {}) };
}

interface Route {
  operation: FakeGoogleOperation;
  // Tham số trong đường dẫn đã giải mã: khóa user, group, member hoặc hộp thư Gmail.
  keys: string[];
}

const ROUTES: { method: string; pattern: RegExp; operation: FakeGoogleOperation }[] = [
  { method: 'POST', pattern: /^admin\/directory\/v1\/users$/, operation: 'users.insert' },
  { method: 'GET', pattern: /^admin\/directory\/v1\/users\/([^/]+)$/, operation: 'users.get' },
  { method: 'PUT', pattern: /^admin\/directory\/v1\/users\/([^/]+)$/, operation: 'users.update' },
  { method: 'DELETE', pattern: /^admin\/directory\/v1\/users\/([^/]+)$/, operation: 'users.delete' },
  { method: 'GET', pattern: /^admin\/directory\/v1\/users\/([^/]+)\/aliases$/, operation: 'users.aliases.list' },
  { method: 'POST', pattern: /^admin\/directory\/v1\/users\/([^/]+)\/aliases$/, operation: 'users.aliases.insert' },
  { method: 'DELETE', pattern: /^admin\/directory\/v1\/users\/([^/]+)\/aliases\/([^/]+)$/, operation: 'users.aliases.delete' },
  { method: 'GET', pattern: /^admin\/directory\/v1\/groups$/, operation: 'groups.list' },
  { method: 'POST', pattern: /^admin\/directory\/v1\/groups$/, operation: 'groups.insert' },
  { method: 'GET', pattern: /^admin\/directory\/v1\/groups\/([^/]+)$/, operation: 'groups.get' },
  { method: 'DELETE', pattern: /^admin\/directory\/v1\/groups\/([^/]+)$/, operation: 'groups.delete' },
  { method: 'GET', pattern: /^admin\/directory\/v1\/groups\/([^/]+)\/members$/, operation: 'members.list' },
  { method: 'POST', pattern: /^admin\/directory\/v1\/groups\/([^/]+)\/members$/, operation: 'members.insert' },
  { method: 'DELETE', pattern: /^admin\/directory\/v1\/groups\/([^/]+)\/members\/([^/]+)$/, operation: 'members.delete' },
  { method: 'GET', pattern: /^groups\/v1\/groups\/([^/]+)$/, operation: 'groupssettings.get' },
  { method: 'PUT', pattern: /^groups\/v1\/groups\/([^/]+)$/, operation: 'groupssettings.update' },
  { method: 'GET', pattern: /^gmail\/v1\/users\/([^/]+)\/settings\/sendAs$/, operation: 'sendAs.list' },
  { method: 'POST', pattern: /^gmail\/v1\/users\/([^/]+)\/settings\/sendAs$/, operation: 'sendAs.create' },
  { method: 'GET', pattern: /^gmail\/v1\/users\/([^/]+)\/settings\/sendAs\/([^/]+)$/, operation: 'sendAs.get' },
  { method: 'DELETE', pattern: /^gmail\/v1\/users\/([^/]+)\/settings\/sendAs\/([^/]+)$/, operation: 'sendAs.delete' },
];

function classify(method: string, pathname: string): Route {
  const path = pathname.replace(/^\//, '');
  for (const route of ROUTES) {
    const match = route.method === method ? route.pattern.exec(path) : null;
    if (match) return { operation: route.operation, keys: match.slice(1).map(decodeURIComponent) };
  }
  return { operation: 'unknown', keys: [] };
}

export interface FakeGoogleOptions {
  clock?: FakeClock;
  // Độ trễ lan truyền thay đổi tới lời gọi đọc (ms của đồng hồ giả lập); mặc định 0.
  propagationMs?: number;
}

export class FakeGoogle {
  readonly calls: FakeGoogleCall[] = [];
  readonly clock: FakeClock;
  propagationMs: number;
  private users = new Map<string, UserRecord>();
  private groups = new Map<string, GroupRecord>();
  private mailboxes = new Map<string, MailboxRecord>();
  private failures: { operation: FakeGoogleOperation | '*'; steps: FailureStep[] }[] = [];
  private sequence = 0;
  private server!: Server;

  constructor(options: FakeGoogleOptions = {}) {
    this.clock = options.clock ?? new FakeClock();
    this.propagationMs = options.propagationMs ?? 0;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => this.handle(req, res, Buffer.concat(chunks).toString('utf8')));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  // Xóa dữ liệu, lời gọi và chuỗi lỗi; máy chủ vẫn chạy để dùng chung cho cả file test. Đồng hồ và propagationMs giữ nguyên.
  reset(): void {
    this.users.clear();
    this.groups.clear();
    this.mailboxes.clear();
    this.calls.length = 0;
    this.failures = [];
  }

  callCount(operation?: FakeGoogleOperation): number {
    return operation === undefined ? this.calls.length : this.calls.filter((call) => call.operation === operation).length;
  }

  // Các lời gọi kế tiếp của `operation` (hoặc mọi thao tác với '*') nhận lần lượt các lỗi này, hết chuỗi thì trả bình thường.
  failNext(operation: FakeGoogleOperation | '*', ...steps: FailureStep[]): void {
    this.failures.push({ operation, steps: [...steps] });
  }

  // ------------------------------------------------------------ dữ liệu gieo (hiện ngay, không qua độ trễ lan truyền)

  addUser(primaryEmail: string, input: FakeUserInput = {}): void {
    const id = input.id ?? this.nextId('u');
    this.users.set(id, {
      id,
      primaries: [{ at: 0, email: primaryEmail }],
      isAdmin: input.isAdmin ?? false,
      isMailboxSetup: input.isMailboxSetup ?? true,
      suspended: input.suspended ?? false,
      aliases: [],
    });
  }

  addUserAlias(primaryEmail: string, alias: string): void {
    const user = this.findUser(primaryEmail, LATEST);
    if (!user) throw new Error('FakeGoogle không có user này');
    user.aliases.push({ value: alias, visibleAt: 0 });
  }

  addGroup(email: string, options: { name?: string; members?: string[]; settings?: Record<string, string> } = {}): void {
    const group = this.newGroup(email, options.name ?? email, 0);
    group.settings = [{ at: 0, values: { ...DEFAULT_GROUP_SETTINGS, ...options.settings } }];
    for (const member of options.members ?? []) group.members.set(lower(member), { value: { id: this.nextId('m'), email: member, role: 'MEMBER' }, visibleAt: 0 });
    this.groups.set(lower(email), group);
  }

  addMailbox(address: string, options: { token?: string; sendAs?: FakeSendAsEntry[] } = {}): void {
    const sendAs = new Map<string, Entry<FakeSendAsEntry>>();
    for (const entry of options.sendAs ?? []) sendAs.set(lower(entry.sendAsEmail), { value: entry, visibleAt: 0 });
    this.mailboxes.set(address, { address, ...(options.token === undefined ? {} : { token: options.token }), sendAs });
  }

  // Thành viên của group theo trạng thái đã tính mọi lần ghi (không qua độ trễ), để test kiểm điều đã ghi.
  membersOf(groupEmail: string): string[] {
    const group = this.liveGroup(groupEmail);
    return group ? [...group.members.values()].filter((entry) => entry.removedAt === undefined).map((entry) => entry.value.email) : [];
  }

  hasGroup(email: string): boolean {
    return this.liveGroup(email) !== undefined;
  }

  // ------------------------------------------------------------ xử lý HTTP

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}${String(this.sequence).padStart(6, '0')}`;
  }

  private newGroup(email: string, name: string, visibleAt: number): GroupRecord {
    return { id: this.nextId('g'), email, name, visibleAt, members: new Map(), settings: [{ at: visibleAt, values: { ...DEFAULT_GROUP_SETTINGS } }] };
  }

  private takeFailure(operation: FakeGoogleOperation): FailureStep | undefined {
    const entry = this.failures.find((failure) => failure.steps.length > 0 && (failure.operation === operation || failure.operation === '*'));
    return entry?.steps.shift();
  }

  private handle(req: IncomingMessage, res: ServerResponse, text: string): void {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://fake.invalid');
    const route = classify(method, url.pathname);
    let body: unknown;
    try {
      body = text === '' ? undefined : (JSON.parse(text) as unknown);
    } catch {
      body = Symbol.for('invalid-json');
    }
    const authorization = req.headers.authorization;
    const call: FakeGoogleCall = {
      operation: route.operation,
      method,
      path: `${url.pathname}${url.search}`,
      authorization,
      status: 0,
      ...(typeof body === 'object' && body !== null ? { body } : {}),
    };
    this.calls.push(call);

    const failure = this.takeFailure(route.operation);
    let reply: Reply;
    if (failure) reply = errorReply(failure.status, failure);
    else if (!authorization) reply = errorReply(401);
    else if (route.operation === 'unknown') reply = errorReply(404, { message: 'Not Found' });
    else reply = this.dispatch(route, url.searchParams, typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : undefined, authorization);
    call.status = reply.status;

    res.writeHead(reply.status, { 'content-type': 'application/json; charset=UTF-8', ...reply.headers });
    res.end(reply.status === 204 ? undefined : JSON.stringify(reply.body));
  }

  private dispatch(route: Route, params: URLSearchParams, body: Record<string, unknown> | undefined, authorization: string): Reply {
    const now = this.clock.now();
    const effective = now + this.propagationMs;
    const [key = '', second = ''] = route.keys;
    switch (route.operation) {
      case 'users.get': {
        const user = this.findUser(key, now);
        return user ? { status: 200, body: this.userResource(user, now) } : errorReply(404, { message: 'Resource Not Found: userKey' });
      }
      case 'users.insert': {
        // Như Google: primaryEmail, name.givenName, name.familyName, password bắt buộc; phản hồi không mang mật khẩu.
        const email = typeof body?.primaryEmail === 'string' ? body.primaryEmail : '';
        const name = body?.name as { givenName?: unknown; familyName?: unknown } | undefined;
        if (email === '' || typeof name?.givenName !== 'string' || typeof name.familyName !== 'string' || typeof body?.password !== 'string') {
          return errorReply(400, { message: 'Missing required field' });
        }
        if (name.givenName.length > 60 || name.familyName.length > 60) return errorReply(400, { message: 'Invalid Input: name' });
        if (this.addressTaken(email)) return errorReply(409);
        const id = this.nextId('u');
        const user: UserRecord = { id, primaries: [{ at: effective, email }], isAdmin: false, isMailboxSetup: true, suspended: false, aliases: [] };
        this.users.set(id, user);
        return { status: 200, body: { ...this.userResource(user, LATEST), changePasswordAtNextLogin: body.changePasswordAtNextLogin === true } };
      }
      case 'users.update': {
        const user = this.findUser(key, LATEST);
        if (!user) return errorReply(404, { message: 'Resource Not Found: userKey' });
        const email = typeof body?.primaryEmail === 'string' ? body.primaryEmail : undefined;
        if (email === undefined || email === '') return errorReply(400, { message: 'Missing required field: primaryEmail' });
        if (lower(email) !== lower(primaryAt(user, LATEST)) && this.addressTaken(email)) return errorReply(409);
        // Địa chỉ cũ thành alias của user, như Google; địa chỉ mới nếu đang là alias của chính user thì thôi làm alias.
        const previous = primaryAt(user, LATEST);
        for (const entry of user.aliases) if (lower(entry.value) === lower(email) && entry.removedAt === undefined) entry.removedAt = effective;
        user.aliases.push({ value: previous, visibleAt: effective });
        user.primaries.push({ at: effective, email });
        return { status: 200, body: { ...this.userResource(user, LATEST) } };
      }
      case 'users.delete': {
        // Như Google: xóa user (khóa là địa chỉ chính hoặc id) mất ngay với mọi lời gọi; alias của hub không phải khóa xóa nên không gỡ nhầm hub.
        const user = [...this.users.values()].find((candidate) => lower(primaryAt(candidate, LATEST)) === lower(key) || candidate.id === key);
        if (!user) return errorReply(404, { message: 'Resource Not Found: userKey' });
        this.users.delete(user.id);
        return { status: 204, body: undefined };
      }
      case 'users.aliases.insert': {
        const user = this.findUser(key, LATEST);
        if (!user) return errorReply(404, { message: 'Resource Not Found: userKey' });
        const alias = typeof body?.alias === 'string' ? body.alias : undefined;
        if (alias === undefined || alias === '') return errorReply(400, { message: 'Missing required field: alias' });
        if (this.addressTaken(alias)) return errorReply(409);
        user.aliases.push({ value: alias, visibleAt: effective });
        return { status: 200, body: { kind: 'admin#directory#alias', alias, primaryEmail: primaryAt(user, LATEST) } };
      }
      case 'users.aliases.delete': {
        const user = this.findUser(key, LATEST);
        if (!user) return errorReply(404, { message: 'Resource Not Found: userKey' });
        const entry = user.aliases.find((candidate) => candidate.removedAt === undefined && lower(candidate.value) === lower(second));
        if (!entry) return errorReply(404, { message: 'Resource Not Found: alias' });
        entry.removedAt = effective;
        return { status: 204, body: undefined };
      }
      case 'users.aliases.list': {
        const user = this.findUser(key, now);
        if (!user) return errorReply(404, { message: 'Resource Not Found: userKey' });
        const aliases = user.aliases.filter((entry) => visibleTo(entry, now)).map((entry) => ({ alias: entry.value, primaryEmail: primaryAt(user, now) }));
        return { status: 200, body: { kind: 'admin#directory#aliases', ...(aliases.length > 0 ? { aliases } : {}) } };
      }
      case 'groups.list': {
        const userKey = params.get('userKey');
        const domain = params.get('domain');
        if (userKey === null && domain === null) return errorReply(400, { message: 'Missing required field: userKey, domain or customer' });
        const matching = [...this.groups.values()].filter((group) => {
          if (!this.visibleGroup(group, now)) return false;
          if (userKey !== null) {
            const member = group.members.get(lower(userKey));
            return member !== undefined && visibleTo(member, now);
          }
          return lower(group.email).endsWith(`@${lower(domain ?? '')}`);
        });
        const { page, nextPageToken } = paginate(matching, params);
        return { status: 200, body: { kind: 'admin#directory#groups', ...(page.length > 0 ? { groups: page.map((group) => this.groupResource(group)) } : {}), ...(nextPageToken ? { nextPageToken } : {}) } };
      }
      case 'groups.insert': {
        const email = typeof body?.email === 'string' ? body.email : undefined;
        if (email === undefined || email === '') return errorReply(400, { message: 'Missing required field: email' });
        if (this.liveGroup(email)) return errorReply(409);
        const group = this.newGroup(email, typeof body?.name === 'string' ? body.name : email, effective);
        this.groups.set(lower(email), group);
        return { status: 200, body: this.groupResource(group) };
      }
      case 'groups.get': {
        const group = this.findGroup(key);
        return group && this.visibleGroup(group, now) ? { status: 200, body: this.groupResource(group) } : errorReply(404, { message: 'Resource Not Found: groupKey' });
      }
      case 'groups.delete': {
        const group = this.liveGroup(key);
        if (!group) return errorReply(404, { message: 'Resource Not Found: groupKey' });
        group.removedAt = effective;
        return { status: 204, body: undefined };
      }
      case 'members.list': {
        const group = this.findGroup(key);
        if (!group || !this.visibleGroup(group, now)) return errorReply(404, { message: 'Resource Not Found: groupKey' });
        const members = [...group.members.values()].filter((entry) => visibleTo(entry, now)).map((entry) => this.memberResource(entry.value));
        const { page, nextPageToken } = paginate(members, params);
        return { status: 200, body: { kind: 'admin#directory#members', ...(page.length > 0 ? { members: page } : {}), ...(nextPageToken ? { nextPageToken } : {}) } };
      }
      case 'members.insert': {
        const group = this.liveGroup(key);
        if (!group) return errorReply(404, { message: 'Resource Not Found: groupKey' });
        const email = typeof body?.email === 'string' ? body.email : undefined;
        if (email === undefined || email === '') return errorReply(400, { message: 'Missing required field: email' });
        const existing = group.members.get(lower(email));
        if (existing && existing.removedAt === undefined) return errorReply(409, { message: 'Member already exists.' });
        const value = { id: this.nextId('m'), email, role: typeof body?.role === 'string' ? body.role : 'MEMBER' };
        group.members.set(lower(email), { value, visibleAt: effective });
        return { status: 200, body: this.memberResource(value) };
      }
      case 'members.delete': {
        const group = this.liveGroup(key);
        if (!group) return errorReply(404, { message: 'Resource Not Found: groupKey' });
        const member = group.members.get(lower(second));
        if (!member || member.removedAt !== undefined) return errorReply(404, { message: 'Resource Not Found: memberKey' });
        member.removedAt = effective;
        return { status: 204, body: undefined };
      }
      case 'groupssettings.get': {
        const group = this.findGroup(key);
        if (!group || !this.visibleGroup(group, now)) return errorReply(404, { message: 'Resource Not Found: groupUniqueId' });
        return { status: 200, body: { kind: 'groupsSettings#groups', email: group.email, ...this.settingsAt(group, now) } };
      }
      case 'groupssettings.update': {
        const group = this.liveGroup(key);
        if (!group) return errorReply(404, { message: 'Resource Not Found: groupUniqueId' });
        const values = Object.fromEntries(Object.entries(body ?? {}).filter((pair): pair is [string, string] => typeof pair[1] === 'string'));
        group.settings.push({ at: effective, values: { ...this.settingsAt(group, Number.MAX_SAFE_INTEGER), ...values } });
        return { status: 200, body: { kind: 'groupsSettings#groups', email: group.email, ...this.settingsAt(group, Number.MAX_SAFE_INTEGER) } };
      }
      case 'sendAs.create': {
        const mailbox = this.resolveMailbox(key, authorization);
        if (!mailbox) return key === 'me' ? errorReply(400, { message: 'Không xác định được hộp thư cho me' }) : errorReply(404);
        const email = typeof body?.sendAsEmail === 'string' ? body.sendAsEmail : undefined;
        if (email === undefined || email === '') return errorReply(400, { message: 'Missing required field: sendAsEmail' });
        const existing = mailbox.sendAs.get(lower(email));
        if (lower(email) === lower(mailbox.address) || (existing && existing.removedAt === undefined)) return errorReply(409, { message: 'Requested entity already exists.' });
        const value: FakeSendAsEntry = {
          sendAsEmail: email,
          ...(typeof body?.displayName === 'string' ? { displayName: body.displayName } : {}),
          verificationStatus: 'accepted',
        };
        mailbox.sendAs.set(lower(email), { value, visibleAt: effective });
        return { status: 200, body: value };
      }
      case 'sendAs.delete': {
        const mailbox = this.resolveMailbox(key, authorization);
        if (!mailbox) return key === 'me' ? errorReply(400, { message: 'Không xác định được hộp thư cho me' }) : errorReply(404);
        if (lower(second) === lower(mailbox.address)) return errorReply(400, { message: 'Cannot delete the primary sendAs.' });
        const entry = mailbox.sendAs.get(lower(second));
        if (!entry || entry.removedAt !== undefined) return errorReply(404, { message: 'Requested entity was not found.' });
        entry.removedAt = effective;
        return { status: 204, body: undefined };
      }
      case 'sendAs.list':
      case 'sendAs.get': {
        const mailbox = this.resolveMailbox(key, authorization);
        if (!mailbox) return key === 'me' ? errorReply(400, { message: 'Không xác định được hộp thư cho me' }) : errorReply(404);
        const primary: FakeSendAsEntry = { sendAsEmail: mailbox.address, verificationStatus: 'accepted' };
        const entries = [primary, ...[...mailbox.sendAs.values()].filter((entry) => visibleTo(entry, now)).map((entry) => entry.value)];
        if (route.operation === 'sendAs.list') return { status: 200, body: { sendAs: entries } };
        const found = entries.find((entry) => lower(entry.sendAsEmail) === lower(second));
        return found ? { status: 200, body: found } : errorReply(404, { message: 'Requested entity was not found.' });
      }
      default:
        return errorReply(404, { message: 'Not Found' });
    }
  }

  // Địa chỉ đã là email chính hay alias của một user nào (theo trạng thái đã tính mọi lần ghi).
  private addressTaken(address: string): boolean {
    return this.findUser(address, LATEST) !== undefined;
  }

  // userKey là email chính, alias (đang hiện) hoặc id.
  private findUser(key: string, now: number): UserRecord | undefined {
    const wanted = lower(key);
    return [...this.users.values()].find(
      (user) => lower(primaryAt(user, now)) === wanted || user.id === key || user.aliases.some((entry) => visibleTo(entry, now) && lower(entry.value) === wanted),
    );
  }

  private findGroup(key: string): GroupRecord | undefined {
    return this.groups.get(lower(key)) ?? [...this.groups.values()].find((group) => group.id === key);
  }

  private visibleGroup(group: GroupRecord, now: number): boolean {
    return group.visibleAt <= now && (group.removedAt === undefined || group.removedAt > now);
  }

  // Group còn tồn tại theo trạng thái đã tính mọi lần ghi (chưa bị xóa, kể cả khi việc xóa chưa hiện ra với lời gọi đọc).
  private liveGroup(key: string): GroupRecord | undefined {
    const group = this.findGroup(key);
    return group && group.removedAt === undefined ? group : undefined;
  }

  private settingsAt(group: GroupRecord, now: number): Record<string, string> {
    return [...group.settings].reverse().find((version) => version.at <= now)?.values ?? {};
  }

  private resolveMailbox(user: string, authorization: string): MailboxRecord | undefined {
    if (user !== 'me') return this.mailboxes.get(user);
    const token = authorization.replace(/^Bearer\s+/i, '');
    return [...this.mailboxes.values()].find((mailbox) => mailbox.token === token) ?? (this.mailboxes.size === 1 ? [...this.mailboxes.values()][0] : undefined);
  }

  private userResource(user: UserRecord, now: number) {
    return { kind: 'admin#directory#user', id: user.id, primaryEmail: primaryAt(user, now), isAdmin: user.isAdmin, isMailboxSetup: user.isMailboxSetup, suspended: user.suspended };
  }

  private groupResource(group: GroupRecord) {
    return { kind: 'admin#directory#group', id: group.id, email: group.email, name: group.name };
  }

  private memberResource(member: { id: string; email: string; role: string }) {
    return { kind: 'admin#directory#member', id: member.id, email: member.email, role: member.role, type: 'USER', status: 'ACTIVE' };
  }
}
