import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

// PLAN-10/TK-01, DSN-3/CMP-04: máy chủ Google Drive giả qua HTTP thật cho test của PLAN-10.
// Chỉ mô phỏng phần Drive API v3 mà module Drive dùng: files list/get/create/update/delete/export, permissions create/list/delete,
// phiên tải resumable. Chọn có chủ ý (ghi lại để TK sau không ngạc nhiên):
//  - `q` hiểu: and, or, not, ngoặc; `appProperties has { key='k' and value='v' }`, `name contains|=|!= '…'`, `fullText contains '…'`,
//    `mimeType =|!= '…'`, `trashed = true|false`, `'<id>' in parents`. Chuỗi thoát `\'` và `\\`. Cú pháp khác → 400 `invalid`.
//    `contains` là chuỗi con không phân biệt hoa thường (Google khớp theo tiền tố từ); fullText xét tên và `content` của mục.
//  - orderBy: folder, modifiedTime, createdTime, name, name_natural, quotaBytesUsed, mỗi khóa có thể kèm ` desc`; trùng khóa giữ thứ tự tạo.
//    name_natural so số tự nhiên, không phân biệt hoa thường. pageSize mặc định 100; pageToken là vị trí (chuỗi).
//  - fields: lấy các khóa cấp đầu; list đọc phần trong `files(...)`; `*` lấy hết; không nêu thì `kind,id,name,mimeType`.
//  - mục không nêu parents nằm trong `root`. Thư mục và Google Doc/Sheet không có `size`; quotaBytesUsed = size hoặc 0.
//  - trashed=true lan xuống hậu duệ (explicitlyTrashed=false); trashed=false gỡ lại các hậu duệ không bị Trash riêng.
//    appProperties trong update gộp vào cái cũ, giá trị null xóa khóa. delete xóa cả hậu duệ; lần hai 404.
//  - mục mới có quyền owner của `hubAddress`. permissions.create tới chính `hubAddress` trả lại mục owner (như Google), tới địa chỉ
//    đã có quyền thì đổi vai trò; địa chỉ lưu chữ nhỏ. Xóa quyền owner → 403 `cannotDeletePermission`.
//  - export chỉ cho mime `application/vnd.google-apps.*`; id trong `exportTooLarge` → 403 `exportSizeLimitExceeded`. alt=media
//    trên Google Doc → 403 `fileNotDownloadable`.
//  - phiên resumable: POST cần `X-Upload-Content-Length`, trả Location chứa `upload_id`; PUT (không cần Authorization) phải mang đúng
//    số byte khai báo, khác → 400 và phiên còn; `nextUploadStoredSize` cho mục tạo ra một cỡ khác (một lần). Phiên dùng xong → 404.
//  - lỗi theo yêu cầu (storageQuotaExceeded, rateLimitExceeded, …) qua failNext. Thiếu Authorization thì 401 (trừ upload.put).

export type FakeDriveOperation =
  | 'files.list'
  | 'files.get'
  | 'files.create'
  | 'files.update'
  | 'files.delete'
  | 'files.export'
  | 'permissions.create'
  | 'permissions.list'
  | 'permissions.delete'
  | 'upload.start'
  | 'upload.put'
  | 'unknown';

export interface FakeDriveCall {
  operation: FakeDriveOperation;
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  // Thân JSON đã parse (chuỗi khi không phải JSON, undefined khi rỗng).
  body: unknown;
  authorization: string | undefined;
  status: number;
}

export interface DriveFailureStep {
  status: number;
  reason?: string;
  message?: string;
  retryAfterSeconds?: number;
}

export interface FakeDrivePermission {
  id: string;
  type: string;
  role: string;
  emailAddress: string;
}

export interface FakeDriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  trashed: boolean;
  explicitlyTrashed: boolean;
  size?: number;
  createdTime: string;
  modifiedTime: string;
  content: Buffer;
  permissions: FakeDrivePermission[];
  shared: boolean;
}

export interface FakeDriveSeed {
  name: string;
  mimeType?: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  trashed?: boolean;
  content?: string;
  modifiedTime?: string;
}

type Json = Record<string, unknown>;
type Predicate = (file: FakeDriveFile) => boolean;

interface Reply {
  status: number;
  body?: unknown;
  raw?: { contentType: string; data: Buffer };
  headers?: Record<string, string>;
}

interface UploadSession {
  metadata: Json;
  declared: number;
}

export const FAKE_DRIVE_ROOT = 'root';
const FOLDER = 'application/vnd.google-apps.folder';
const GOOGLE_APPS = 'application/vnd.google-apps.';
const DEFAULT_FIELDS = ['kind', 'id', 'name', 'mimeType'];

const ERROR_DEFAULTS: Record<number, { reason: string; message: string }> = {
  400: { reason: 'invalid', message: 'Invalid Value' },
  401: { reason: 'authError', message: 'Invalid Credentials' },
  403: { reason: 'forbidden', message: 'Forbidden' },
  404: { reason: 'notFound', message: 'File not found' },
  429: { reason: 'rateLimitExceeded', message: 'Rate Limit Exceeded' },
  500: { reason: 'backendError', message: 'Backend Error' },
};

function errorReply(status: number, overrides: Omit<DriveFailureStep, 'status'> = {}): Reply {
  const defaults = ERROR_DEFAULTS[status] ?? ERROR_DEFAULTS[status >= 500 ? 500 : 400]!;
  const message = overrides.message ?? defaults.message;
  const reason = overrides.reason ?? defaults.reason;
  return {
    status,
    body: { error: { code: status, message, errors: [{ domain: 'global', reason, message }] } },
    headers: overrides.retryAfterSeconds === undefined ? undefined : { 'retry-after': String(overrides.retryAfterSeconds) },
  };
}

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------- truy vấn q

class QueryError extends Error {}

const TOKEN = /\s*(?:'((?:[^'\\]|\\.)*)'|(\(|\)|\{|\}|!=|=)|([A-Za-z_][A-Za-z0-9_]*))/y;

interface Token {
  kind: 'string' | 'punct' | 'word';
  value: string;
}

function tokenize(q: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < q.length) {
    if (/^\s*$/.test(q.slice(TOKEN.lastIndex))) break;
    const m = TOKEN.exec(q);
    if (!m) throw new QueryError();
    if (m[1] !== undefined) tokens.push({ kind: 'string', value: m[1].replace(/\\(.)/g, '$1') });
    else if (m[2] !== undefined) tokens.push({ kind: 'punct', value: m[2] });
    else tokens.push({ kind: 'word', value: m[3]! });
  }
  return tokens;
}

const lower = (value: string): string => value.toLowerCase();

function parseQuery(q: string): Predicate {
  const tokens = tokenize(q);
  let index = 0;
  const peek = (): Token | undefined => tokens[index];
  const next = (): Token => {
    const token = tokens[index++];
    if (!token) throw new QueryError();
    return token;
  };
  const expect = (kind: Token['kind'], value?: string): string => {
    const token = next();
    if (token.kind !== kind || (value !== undefined && lower(token.value) !== value)) throw new QueryError();
    return token.value;
  };
  const isWord = (value: string): boolean => peek()?.kind === 'word' && lower(peek()!.value) === value;

  const compare = (actual: (f: FakeDriveFile) => string, contains: boolean): Predicate => {
    const op = next();
    const value = expect('string');
    if (op.kind === 'word' && lower(op.value) === 'contains' && contains) return (f) => lower(actual(f)).includes(lower(value));
    if (op.kind === 'punct' && op.value === '=') return (f) => actual(f) === value;
    if (op.kind === 'punct' && op.value === '!=') return (f) => actual(f) !== value;
    throw new QueryError();
  };

  const atom = (): Predicate => {
    const token = next();
    if (token.kind === 'punct' && token.value === '(') {
      const inner = or();
      expect('punct', ')');
      return inner;
    }
    if (token.kind === 'string') {
      expect('word', 'in');
      expect('word', 'parents');
      return (f) => f.parents.includes(token.value);
    }
    if (token.kind !== 'word') throw new QueryError();
    switch (token.value) {
      case 'name':
        return compare((f) => f.name, true);
      case 'mimeType':
        return compare((f) => f.mimeType, false);
      case 'fullText': {
        expect('word', 'contains');
        const value = lower(expect('string'));
        return (f) => lower(f.name).includes(value) || lower(f.content.toString('utf8')).includes(value);
      }
      case 'trashed': {
        expect('punct', '=');
        const value = lower(expect('word'));
        if (value !== 'true' && value !== 'false') throw new QueryError();
        return (f) => f.trashed === (value === 'true');
      }
      case 'appProperties': {
        expect('word', 'has');
        expect('punct', '{');
        expect('word', 'key');
        expect('punct', '=');
        const key = expect('string');
        expect('word', 'and');
        expect('word', 'value');
        expect('punct', '=');
        const value = expect('string');
        expect('punct', '}');
        return (f) => f.appProperties[key] === value;
      }
    }
    throw new QueryError();
  };
  const not = (): Predicate => {
    if (!isWord('not')) return atom();
    index += 1;
    const inner = atom();
    return (f) => !inner(f);
  };
  const and = (): Predicate => {
    let left = not();
    while (isWord('and')) {
      index += 1;
      const l = left;
      const r = not();
      left = (f) => l(f) && r(f);
    }
    return left;
  };
  const or = (): Predicate => {
    let left = and();
    while (isWord('or')) {
      index += 1;
      const l = left;
      const r = and();
      left = (f) => l(f) || r(f);
    }
    return left;
  };

  if (tokens.length === 0) return () => true;
  const predicate = or();
  if (index !== tokens.length) throw new QueryError();
  return predicate;
}

type Comparator = (a: FakeDriveFile, b: FakeDriveFile) => number;

function parseOrderBy(orderBy: string | null): Comparator | null {
  if (orderBy === null || orderBy.trim() === '') return () => 0;
  const keys: Comparator[] = [];
  for (const part of orderBy.split(',')) {
    const [key, direction, extra] = part.trim().split(/\s+/);
    if (extra !== undefined || (direction !== undefined && direction !== 'desc')) return null;
    let base: Comparator;
    if (key === 'folder') base = (a, b) => Number(b.mimeType === FOLDER) - Number(a.mimeType === FOLDER);
    else if (key === 'modifiedTime' || key === 'createdTime') base = (a, b) => a[key].localeCompare(b[key]);
    else if (key === 'name') base = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    else if (key === 'quotaBytesUsed') base = (a, b) => (a.size ?? 0) - (b.size ?? 0);
    else if (key === 'name_natural') base = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    else return null;
    keys.push(direction === 'desc' ? (a, b) => base(b, a) : base);
  }
  return (a, b) => {
    for (const key of keys) {
      const result = key(a, b);
      if (result !== 0) return result;
    }
    return 0;
  };
}

// Tách danh sách fields ở cấp đầu (dấu phẩy ngoài ngoặc).
function splitFields(spec: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of spec) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else current += char;
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

function project(resource: Json, fields: string[] | '*'): Json {
  if (fields === '*') return resource;
  return Object.fromEntries(fields.filter((key) => resource[key] !== undefined).map((key) => [key, resource[key]]));
}

function fileFields(spec: string | null): string[] | '*' {
  if (spec === null) return DEFAULT_FIELDS;
  if (spec.trim() === '*') return '*';
  return splitFields(spec).map((field) => field.replace(/\(.*$/, ''));
}

function listFileFields(spec: string | null): string[] | '*' {
  if (spec === null) return DEFAULT_FIELDS;
  if (spec.trim() === '*') return '*';
  const files = splitFields(spec).find((field) => field.startsWith('files'));
  if (files === undefined) return [];
  const inner = /^files\((.*)\)$/.exec(files);
  return inner ? fileFields(inner[1]!) : '*';
}

// ---------------------------------------------------------------- máy chủ

const ROUTE = /^(upload\/)?drive\/v3\/files(?:\/([^/]+)(?:\/(export|permissions)(?:\/([^/]+))?)?)?$/;

export class FakeDrive {
  readonly calls: FakeDriveCall[] = [];
  // Địa chỉ hub chủ My Drive: chủ của mọi mục mới.
  hubAddress = 'hub@example.invalid';
  // id các Google Doc/Sheet mà export bị Google từ chối vì cỡ.
  readonly exportTooLarge = new Set<string>();
  // Cỡ ghi cho mục của lần PUT thành công kế tiếp (rồi xóa), thay cho số byte thật.
  nextUploadStoredSize: number | undefined;
  private readonly files = new Map<string, FakeDriveFile>();
  private readonly sessions = new Map<string, UploadSession>();
  private failures: { operation: FakeDriveOperation | '*'; steps: DriveFailureStep[] }[] = [];
  private clock = Date.parse('2026-01-01T00:00:00.000Z');
  private server!: Server;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => this.handle(req, res, Buffer.concat(chunks)));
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

  reset(): void {
    this.files.clear();
    this.sessions.clear();
    this.calls.length = 0;
    this.failures = [];
    this.exportTooLarge.clear();
    this.nextUploadStoredSize = undefined;
    this.hubAddress = 'hub@example.invalid';
    this.clock = Date.parse('2026-01-01T00:00:00.000Z');
  }

  file(id: string): FakeDriveFile | undefined {
    return this.files.get(id);
  }

  // Đặt thẳng một mục vào kho, không qua HTTP và không ghi lời gọi.
  seed(input: FakeDriveSeed): FakeDriveFile {
    const file = this.create({
      name: input.name,
      mimeType: input.mimeType ?? 'text/plain',
      parents: input.parents,
      appProperties: input.appProperties,
      content: Buffer.from(input.content ?? '', 'utf8'),
    });
    if (input.modifiedTime !== undefined) file.modifiedTime = input.modifiedTime;
    if (input.trashed) this.setTrashed(file, true);
    return file;
  }

  callCount(operation?: FakeDriveOperation): number {
    return operation === undefined ? this.calls.length : this.calls.filter((call) => call.operation === operation).length;
  }

  // Các lời gọi kế tiếp của `operation` (hoặc mọi thao tác với '*') nhận lần lượt các lỗi này, hết chuỗi thì trả bình thường.
  failNext(operation: FakeDriveOperation | '*', ...steps: DriveFailureStep[]): void {
    this.failures.push({ operation, steps: [...steps] });
  }

  private now(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  private handle(req: IncomingMessage, res: ServerResponse, raw: Buffer): void {
    const url = new URL(req.url ?? '/', 'http://fake.invalid');
    const method = req.method ?? 'GET';
    const match = ROUTE.exec(url.pathname.replace(/^\//, ''));
    const operation = classify(method, match);
    let body: unknown;
    if (operation !== 'upload.put' && raw.length > 0) {
      try {
        body = JSON.parse(raw.toString('utf8')) as unknown;
      } catch {
        body = raw.toString('utf8');
      }
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) if (typeof value === 'string') headers[key] = value;
    const call: FakeDriveCall = {
      operation,
      method,
      path: `${url.pathname}${url.search}`,
      query: Object.fromEntries(url.searchParams),
      headers,
      body,
      authorization: req.headers.authorization,
      status: 0,
    };
    this.calls.push(call);

    const failure = this.failures.find((f) => f.steps.length > 0 && (f.operation === operation || f.operation === '*'))?.steps.shift();
    let reply: Reply;
    if (failure) reply = errorReply(failure.status, failure);
    else if (!call.authorization && operation !== 'upload.put') reply = errorReply(401);
    else {
      try {
        reply = this.dispatch(operation, match, url.searchParams, body, raw, headers);
      } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        reply = errorReply(400, { message: 'Invalid Value', reason: 'invalid' });
      }
    }
    call.status = reply.status;
    if (reply.raw) {
      res.writeHead(reply.status, { 'content-type': reply.raw.contentType, ...reply.headers });
      res.end(reply.raw.data);
      return;
    }
    if (reply.body === undefined) {
      res.writeHead(reply.status, reply.headers);
      res.end();
      return;
    }
    res.writeHead(reply.status, { 'content-type': 'application/json; charset=UTF-8', ...reply.headers });
    res.end(JSON.stringify(reply.body));
  }

  private dispatch(
    operation: FakeDriveOperation,
    match: RegExpExecArray | null,
    params: URLSearchParams,
    body: unknown,
    raw: Buffer,
    headers: Record<string, string>,
  ): Reply {
    if (operation === 'unknown' || !match) return errorReply(404);
    const input = isRecord(body) ? body : {};
    const fields = fileFields(params.get('fields'));

    switch (operation) {
      case 'files.list':
        return { status: 200, body: this.list(params) };
      case 'files.create':
        return { status: 200, body: project(this.resource(this.createFrom(input, Buffer.alloc(0))), fields) };
      case 'upload.start': {
        const declared = headers['x-upload-content-length'];
        if (declared === undefined || !/^\d+$/.test(declared)) return errorReply(400, { reason: 'badContent', message: 'Missing X-Upload-Content-Length' });
        const id = randomUUID().replaceAll('-', '');
        this.sessions.set(id, { metadata: input, declared: Number(declared) });
        return { status: 200, headers: { location: `${this.baseUrl}/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` } };
      }
      case 'upload.put': {
        const id = params.get('upload_id') ?? '';
        const session = this.sessions.get(id);
        if (!session) return errorReply(404, { reason: 'notFound', message: 'Upload session not found' });
        if (raw.length !== session.declared) return errorReply(400, { reason: 'badContent', message: 'Content length does not match' });
        this.sessions.delete(id);
        const file = this.createFrom(session.metadata, raw);
        if (this.nextUploadStoredSize !== undefined) {
          file.size = this.nextUploadStoredSize;
          this.nextUploadStoredSize = undefined;
        }
        return { status: 200, body: project(this.resource(file), fields) };
      }
    }

    const file = this.files.get(decodeURIComponent(match[2]!));
    if (!file) return errorReply(404, { message: `File not found: ${match[2]!}.` });
    switch (operation) {
      case 'files.get':
        if (params.get('alt') === 'media') {
          if (file.mimeType.startsWith(GOOGLE_APPS)) return errorReply(403, { reason: 'fileNotDownloadable', message: 'Use Export with Docs Editors files.' });
          return { status: 200, raw: { contentType: file.mimeType, data: file.content } };
        }
        return { status: 200, body: project(this.resource(file), fields) };
      case 'files.update': {
        if (typeof input.name === 'string') file.name = input.name;
        if (isRecord(input.appProperties)) {
          for (const [key, value] of Object.entries(input.appProperties)) {
            if (value === null) delete file.appProperties[key];
            else file.appProperties[key] = String(value);
          }
        }
        const remove = (params.get('removeParents') ?? '').split(',').filter(Boolean);
        const add = (params.get('addParents') ?? '').split(',').filter(Boolean);
        if (add.some((parent) => parent !== FAKE_DRIVE_ROOT && !this.files.has(parent))) return errorReply(404);
        file.parents = [...file.parents.filter((parent) => !remove.includes(parent)), ...add.filter((parent) => !file.parents.includes(parent))];
        if (typeof input.trashed === 'boolean') this.setTrashed(file, input.trashed);
        file.modifiedTime = this.now();
        return { status: 200, body: project(this.resource(file), fields) };
      }
      case 'files.delete':
        for (const descendant of this.descendants(file)) this.files.delete(descendant.id);
        this.files.delete(file.id);
        return { status: 204 };
      case 'files.export': {
        if (!file.mimeType.startsWith(GOOGLE_APPS)) return errorReply(403, { reason: 'fileNotExportable', message: 'Export only supports Docs Editors files.' });
        if (this.exportTooLarge.has(file.id)) return errorReply(403, { reason: 'exportSizeLimitExceeded', message: 'This file is too large to be exported.' });
        const mimeType = params.get('mimeType');
        if (!mimeType) return errorReply(400, { reason: 'required', message: 'Required parameter: mimeType' });
        return { status: 200, raw: { contentType: mimeType, data: Buffer.from(`fake export ${mimeType} of ${file.name}`, 'utf8') } };
      }
      case 'permissions.list':
        return { status: 200, body: { kind: 'drive#permissionList', permissions: file.permissions.map(permissionResource) } };
      case 'permissions.create': {
        const email = typeof input.emailAddress === 'string' ? lower(input.emailAddress) : '';
        if (email === '' || typeof input.role !== 'string') return errorReply(400, { reason: 'required', message: 'Permission emailAddress and role are required' });
        let permission = file.permissions.find((entry) => entry.emailAddress === email);
        if (permission && permission.role !== 'owner') permission.role = input.role;
        if (!permission) {
          permission = { id: String(Math.floor(Math.random() * 1e17)), type: String(input.type ?? 'user'), role: input.role, emailAddress: email };
          file.permissions.push(permission);
        }
        file.shared = file.permissions.some((entry) => entry.role !== 'owner');
        return { status: 200, body: permissionResource(permission) };
      }
      case 'permissions.delete': {
        const permission = file.permissions.find((entry) => entry.id === decodeURIComponent(match[4] ?? ''));
        if (!permission) return errorReply(404, { message: 'Permission not found' });
        if (permission.role === 'owner') return errorReply(403, { reason: 'cannotDeletePermission', message: 'The owner of a file cannot be removed.' });
        file.permissions = file.permissions.filter((entry) => entry !== permission);
        file.shared = file.permissions.some((entry) => entry.role !== 'owner');
        return { status: 204 };
      }
    }
    return errorReply(404);
  }

  private createFrom(input: Json, content: Buffer): FakeDriveFile {
    return this.create({
      name: typeof input.name === 'string' ? input.name : 'Untitled',
      mimeType: typeof input.mimeType === 'string' ? input.mimeType : 'application/octet-stream',
      parents: Array.isArray(input.parents) ? input.parents.map(String) : undefined,
      appProperties: isRecord(input.appProperties) ? Object.fromEntries(Object.entries(input.appProperties).map(([k, v]) => [k, String(v)])) : undefined,
      content,
    });
  }

  private create(input: { name: string; mimeType: string; parents?: string[]; appProperties?: Record<string, string>; content: Buffer }): FakeDriveFile {
    const time = this.now();
    const file: FakeDriveFile = {
      id: randomUUID().replaceAll('-', ''),
      name: input.name,
      mimeType: input.mimeType,
      parents: input.parents && input.parents.length > 0 ? [...input.parents] : [FAKE_DRIVE_ROOT],
      appProperties: { ...input.appProperties },
      trashed: false,
      explicitlyTrashed: false,
      ...(input.mimeType.startsWith(GOOGLE_APPS) ? {} : { size: input.content.length }),
      createdTime: time,
      modifiedTime: time,
      content: input.content,
      permissions: [{ id: String(Math.floor(Math.random() * 1e17)), type: 'user', role: 'owner', emailAddress: lower(this.hubAddress) }],
      shared: false,
    };
    this.files.set(file.id, file);
    return file;
  }

  private descendants(file: FakeDriveFile): FakeDriveFile[] {
    const result: FakeDriveFile[] = [];
    const queue = [file.id];
    while (queue.length > 0) {
      const parent = queue.shift()!;
      for (const child of this.files.values()) {
        if (child.parents.includes(parent) && !result.includes(child)) {
          result.push(child);
          queue.push(child.id);
        }
      }
    }
    return result;
  }

  private setTrashed(file: FakeDriveFile, trashed: boolean): void {
    file.trashed = trashed;
    file.explicitlyTrashed = trashed;
    for (const descendant of this.descendants(file)) {
      if (trashed && !descendant.trashed) {
        descendant.trashed = true;
        descendant.explicitlyTrashed = false;
      } else if (!trashed && descendant.trashed && !descendant.explicitlyTrashed) descendant.trashed = false;
    }
  }

  private list(params: URLSearchParams): Json {
    const predicate = parseQuery(params.get('q') ?? '');
    const comparator = parseOrderBy(params.get('orderBy'));
    if (!comparator) throw new QueryError();
    const items = [...this.files.values()].filter(predicate).sort(comparator);
    const offset = Number(params.get('pageToken') ?? 0);
    const size = Math.min(Number(params.get('pageSize') ?? 100), 1000);
    const page = items.slice(offset, offset + size);
    const fields = listFileFields(params.get('fields'));
    return {
      kind: 'drive#fileList',
      files: page.map((file) => project(this.resource(file), fields)),
      ...(offset + size < items.length ? { nextPageToken: String(offset + size) } : {}),
    };
  }

  private resource(file: FakeDriveFile): Json {
    return {
      kind: 'drive#file',
      id: file.id,
      name: file.name,
      mimeType: file.mimeType,
      parents: [...file.parents],
      appProperties: { ...file.appProperties },
      trashed: file.trashed,
      explicitlyTrashed: file.explicitlyTrashed,
      ...(file.size === undefined ? {} : { size: String(file.size) }),
      quotaBytesUsed: String(file.size ?? 0),
      createdTime: file.createdTime,
      modifiedTime: file.modifiedTime,
      shared: file.shared,
      webViewLink: `https://drive.google.com/file/d/${file.id}/view?usp=drivesdk`,
    };
  }
}

function classify(method: string, match: RegExpExecArray | null): FakeDriveOperation {
  if (!match) return 'unknown';
  const [, upload, fileId, sub, subId] = match;
  if (upload !== undefined) return fileId !== undefined ? 'unknown' : method === 'POST' ? 'upload.start' : method === 'PUT' ? 'upload.put' : 'unknown';
  if (fileId === undefined) return method === 'GET' ? 'files.list' : method === 'POST' ? 'files.create' : 'unknown';
  if (sub === 'export') return method === 'GET' && subId === undefined ? 'files.export' : 'unknown';
  if (sub === 'permissions') {
    if (subId === undefined) return method === 'GET' ? 'permissions.list' : method === 'POST' ? 'permissions.create' : 'unknown';
    return method === 'DELETE' ? 'permissions.delete' : 'unknown';
  }
  if (method === 'GET') return 'files.get';
  if (method === 'PATCH') return 'files.update';
  if (method === 'DELETE') return 'files.delete';
  return 'unknown';
}

function permissionResource(permission: FakeDrivePermission): Json {
  return { kind: 'drive#permission', ...permission };
}
