import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

// PLAN-4/TK-01, DSN-1/CMP-05, DSN-1/DEC-12: máy chủ Gmail giả qua HTTP thật cho test của PLAN-4 (client Gmail, chỉ mục từ history, gửi, nhập, đồng bộ bù).
// Chỉ mô phỏng phần Gmail API v1 mà mail dùng: list, get (minimal, metadata, full, raw), batch, history, modify, send, import, delete (xóa hẳn), đọc send-as, labels.list và labels.create.
// Chọn có chủ ý (ghi lại để TK sau không ngạc nhiên):
//  - q của list chỉ hiểu `rfc822msgid:<giá trị>` và `subject:<giá trị không có khoảng trắng>` (Subject chứa giá trị, không phân biệt hoa thường); q khác trả 400 thay vì lặng lẽ bỏ qua.
//  - rewriteMessageIdOnSend (mặc định tắt): messages.send thay Message-ID của thư bằng ID do Gmail đặt, như Gmail thật (PLAN-3/TK-61).
//  - một lời gọi modify là MỘT bản ghi history (có thể mang cả labelsAdded và labelsRemoved), và không ghi gì khi label không đổi.
//  - thư nhập (import) không có label nếu metadata không nêu labelIds.
//  - attachments.get trả {size, data} base64url của đúng part có attachmentId (`<id thư>-<partId>`).
//  - thiếu Authorization thì 401; `me` đi theo token gán cho hộp thư, không có thì dùng hộp thư duy nhất.

export type FakeOperation =
  | 'messages.list'
  | 'messages.get'
  | 'messages.attachments.get'
  | 'batch'
  | 'history.list'
  | 'messages.modify'
  | 'messages.send'
  | 'messages.import'
  | 'messages.delete'
  | 'settings.sendAs.list'
  | 'labels.list'
  | 'labels.create'
  | 'unknown';

export interface FakeGmailCall {
  operation: FakeOperation;
  method: string;
  // Đường dẫn kèm query như client gửi.
  path: string;
  // Hộp thư đã được phân giải (địa chỉ hub); là chuỗi trong URL nếu không có hộp thư đó.
  user: string;
  authorization: string | undefined;
  status: number;
  // Số lời gọi con trong một lệnh batch.
  batchParts?: number;
}

export interface FailureStep {
  status: number;
  reason?: string;
  message?: string;
  retryAfterSeconds?: number;
}

export interface FakeMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  // Mili giây, như internalDate của Gmail.
  internalDate: number;
  historyId: string;
  raw: string;
}

export interface DeliverInput {
  raw: string;
  id?: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: number;
}

export interface SendAsEntry {
  sendAsEmail: string;
  displayName?: string;
  replyToAddress?: string;
  isPrimary?: boolean;
  isDefault?: boolean;
  verificationStatus?: string;
}

// ---------------------------------------------------------------- MIME tối thiểu

interface Header {
  name: string;
  value: string;
}

interface Entity {
  headers: Header[];
  body: string;
}

function parseEntity(text: string): Entity {
  const split = /\r?\n\r?\n/.exec(text);
  const head = split ? text.slice(0, split.index) : text;
  const body = split ? text.slice(split.index + split[0].length) : '';
  const headers: Header[] = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && headers.length > 0) {
      headers[headers.length - 1]!.value += ` ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon > 0) headers.push({ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() });
  }
  return { headers, body };
}

const headerOf = (headers: Header[], name: string): string | undefined =>
  headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

const paramOf = (value: string | undefined, name: string): string | undefined => {
  const match = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(value ?? '');
  return match ? (match[1] ?? match[2]) : undefined;
};

function splitMultipart(body: string, boundary: string): string[] {
  const parts: string[] = [];
  for (const segment of body.split(`--${boundary}`).slice(1)) {
    if (segment.startsWith('--')) break;
    parts.push(segment.replace(/^\r?\n/, '').replace(/\r?\n$/, ''));
  }
  return parts;
}

function decodeBody(body: string, encoding: string | undefined): Buffer {
  const cte = (encoding ?? '').toLowerCase();
  if (cte === 'base64') return Buffer.from(body.replace(/\s/g, ''), 'base64');
  if (cte === 'quoted-printable') {
    const source = Buffer.from(body.replace(/=\r?\n/g, ''), 'utf8');
    const bytes: number[] = [];
    for (let i = 0; i < source.length; i += 1) {
      const hex = source.subarray(i + 1, i + 3).toString('latin1');
      if (source[i] === 0x3d && /^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 2;
      } else bytes.push(source[i]!);
    }
    return Buffer.from(bytes);
  }
  return Buffer.from(body, 'utf8');
}

interface Payload {
  partId: string;
  mimeType: string;
  filename: string;
  headers: Header[];
  body: { size: number; data?: string; attachmentId?: string };
  parts?: Payload[];
}

function toPayload(entity: Entity, partId: string, messageId: string, bytes?: Map<string, Buffer>): Payload {
  const contentType = headerOf(entity.headers, 'content-type') ?? 'text/plain; charset=us-ascii';
  const mimeType = contentType.split(';')[0]!.trim().toLowerCase();
  const filename =
    paramOf(headerOf(entity.headers, 'content-disposition'), 'filename') ?? paramOf(contentType, 'name') ?? '';
  const boundary = paramOf(contentType, 'boundary');
  if (mimeType.startsWith('multipart/') && boundary) {
    return {
      partId,
      mimeType,
      filename: '',
      headers: entity.headers,
      body: { size: 0 },
      parts: splitMultipart(entity.body, boundary).map((part, index) =>
        toPayload(parseEntity(part), partId === '' ? `${index}` : `${partId}.${index}`, messageId, bytes),
      ),
    };
  }
  const decoded = decodeBody(entity.body, headerOf(entity.headers, 'content-transfer-encoding'));
  if (filename) bytes?.set(`${messageId}-${partId}`, decoded);
  const body = filename
    ? { size: decoded.length, attachmentId: `${messageId}-${partId}` }
    : { size: decoded.length, data: decoded.toString('base64url') };
  return { partId, mimeType, filename, headers: entity.headers, body };
}

function firstText(payload: Payload): string {
  if (payload.parts) return payload.parts.map(firstText).find((text) => text !== '') ?? '';
  if (payload.filename || payload.body.data === undefined) return '';
  const text = Buffer.from(payload.body.data, 'base64url').toString('utf8');
  return payload.mimeType === 'text/html' ? text.replace(/<[^>]*>/g, ' ') : payload.mimeType === 'text/plain' ? text : '';
}

const normalizeMessageId = (value: string): string => value.trim().replace(/^<|>$/g, '');

// ---------------------------------------------------------------- hộp thư

interface HistoryRecord {
  id: number;
  messagesAdded?: { id: string; threadId: string; labelIds: string[] }[];
  labelsAdded?: { id: string; threadId: string; labelIds: string[]; all: string[] }[];
  labelsRemoved?: { id: string; threadId: string; labelIds: string[]; all: string[] }[];
}

const HISTORY_TYPE_KEY = {
  messageAdded: 'messagesAdded',
  labelAdded: 'labelsAdded',
  labelRemoved: 'labelsRemoved',
} as const;

export class FakeMailbox {
  // Thư đã gửi qua messages.send, theo thứ tự gửi.
  readonly sent: FakeMessage[] = [];
  private readonly store = new Map<string, FakeMessage>();
  private readonly records: HistoryRecord[] = [];
  private sendAsEntries: SendAsEntry[] = [];
  private readonly userLabels: { id: string; name: string; type: 'user' }[] = [];
  private sequence = 0;
  private historyCounter = 1000;
  private oldestHistory = 0;

  constructor(
    readonly address: string,
    readonly token?: string,
  ) {}

  get historyId(): string {
    return String(this.historyCounter);
  }

  message(id: string): FakeMessage | undefined {
    return this.store.get(id);
  }

  messages(): FakeMessage[] {
    return [...this.store.values()];
  }

  // Thư vào hộp thư từ bên ngoài (nhận thư), mặc định có label INBOX và UNREAD.
  deliver(input: DeliverInput): FakeMessage {
    return this.add(input.raw, input.labelIds ?? ['INBOX', 'UNREAD'], input);
  }

  // Các alias gửi đi mà hub đã có (send-as); địa chỉ hub luôn là bản ghi chính.
  setSendAs(entries: SendAsEntry[]): void {
    this.sendAsEntries = entries;
  }

  // Label người dùng (labels.list, labels.create); label hệ thống không liệt kê.
  labels(): { id: string; name: string; type: 'user' }[] {
    return [...this.userLabels];
  }

  /** @internal */
  createLabel(name: string): { id: string; name: string; type: 'user' } | undefined {
    if (this.userLabels.some((label) => label.name.toLowerCase() === name.toLowerCase())) return undefined;
    const label = { id: `Label_${this.userLabels.length + 1}`, name, type: 'user' as const };
    this.userLabels.push(label);
    return label;
  }

  sendAs(): SendAsEntry[] {
    return [
      { sendAsEmail: this.address, displayName: '', isPrimary: true, isDefault: true, verificationStatus: 'accepted' },
      ...this.sendAsEntries,
    ];
  }

  // Giả lập Gmail đã bỏ history cũ: startHistoryId nhỏ hơn mốc hiện tại trả 404, client phải đồng bộ bù.
  truncateHistory(): void {
    this.oldestHistory = this.historyCounter;
  }

  /** @internal dùng cho handler HTTP. */
  add(raw: string, labelIds: string[], options: Omit<DeliverInput, 'raw' | 'labelIds'> = {}): FakeMessage {
    this.sequence += 1;
    const id = options.id ?? (0x18f0_0000_0000 + this.sequence).toString(16);
    const withId = headerOf(parseEntity(raw).headers, 'message-id') ? raw : `Message-ID: <${id}@mail.gmail.com>\r\n${raw}`;
    this.historyCounter += 1;
    const message: FakeMessage = {
      id,
      threadId: options.threadId ?? id,
      labelIds: [...labelIds],
      internalDate: options.internalDate ?? Date.now(),
      historyId: String(this.historyCounter),
      raw: withId,
    };
    this.store.set(id, message);
    this.records.push({
      id: this.historyCounter,
      messagesAdded: [{ id, threadId: message.threadId, labelIds: [...message.labelIds] }],
    });
    return message;
  }

  /** @internal xóa hẳn một thư (messages.delete). */
  remove(id: string): boolean {
    return this.store.delete(id);
  }

  /** @internal */
  changeLabels(id: string, add: string[], remove: string[]): FakeMessage | undefined {
    const message = this.store.get(id);
    if (!message) return undefined;
    const added = [...new Set(add)].filter((label) => !message.labelIds.includes(label));
    const removed = [...new Set(remove)].filter((label) => message.labelIds.includes(label));
    if (added.length === 0 && removed.length === 0) return message;
    message.labelIds = [...message.labelIds.filter((label) => !removed.includes(label)), ...added];
    this.historyCounter += 1;
    message.historyId = String(this.historyCounter);
    const entry = (labelIds: string[]) => ({ id, threadId: message.threadId, labelIds, all: [...message.labelIds] });
    this.records.push({
      id: this.historyCounter,
      ...(added.length > 0 ? { labelsAdded: [entry(added)] } : {}),
      ...(removed.length > 0 ? { labelsRemoved: [entry(removed)] } : {}),
    });
    return message;
  }

  /** @internal trả undefined khi startHistoryId đã bị cắt. */
  historySince(startHistoryId: number, types: string[]): HistoryRecord[] | undefined {
    if (startHistoryId < this.oldestHistory) return undefined;
    const keys = types.map((type) => HISTORY_TYPE_KEY[type as keyof typeof HISTORY_TYPE_KEY]).filter(Boolean);
    return this.records
      .filter((record) => record.id > startHistoryId)
      .map((record) => (keys.length === 0 ? record : (Object.fromEntries(Object.entries(record).filter(([key]) => key === 'id' || keys.includes(key as never))) as unknown as HistoryRecord)))
      .filter((record) => Object.keys(record).length > 1);
  }
}

// ---------------------------------------------------------------- máy chủ

interface Failure {
  operation: FakeOperation | '*';
  steps: FailureStep[];
}

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

interface Incoming {
  method: string;
  url: URL;
  headers: Record<string, string | undefined>;
  body: string;
}

const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

const ERROR_DEFAULTS: Record<number, { status: string; reason: string; domain: string; message: string }> = {
  400: { status: 'INVALID_ARGUMENT', reason: 'invalidArgument', domain: 'global', message: 'Invalid request.' },
  401: { status: 'UNAUTHENTICATED', reason: 'authError', domain: 'global', message: 'Invalid Credentials' },
  403: { status: 'PERMISSION_DENIED', reason: 'forbidden', domain: 'global', message: 'Forbidden' },
  404: { status: 'NOT_FOUND', reason: 'notFound', domain: 'global', message: 'Requested entity was not found.' },
  429: { status: 'RESOURCE_EXHAUSTED', reason: 'rateLimitExceeded', domain: 'usageLimits', message: 'Rate Limit Exceeded' },
  500: { status: 'INTERNAL', reason: 'backendError', domain: 'global', message: 'Backend Error' },
  503: { status: 'UNAVAILABLE', reason: 'backendError', domain: 'global', message: 'Backend Error' },
};

function errorReply(status: number, overrides: { reason?: string; message?: string; retryAfterSeconds?: number } = {}): Reply {
  const defaults = ERROR_DEFAULTS[status] ?? { ...ERROR_DEFAULTS[status >= 500 ? 500 : 400]! };
  const message = overrides.message ?? defaults.message;
  const reason = overrides.reason ?? defaults.reason;
  return {
    status,
    body: { error: { code: status, message, errors: [{ message, domain: defaults.domain, reason }], status: defaults.status } },
    headers: overrides.retryAfterSeconds === undefined ? undefined : { 'retry-after': String(overrides.retryAfterSeconds) },
  };
}

const MESSAGES_ROUTE = /^(upload\/)?gmail\/v1\/users\/([^/]+)\/(.+)$/;

export class FakeGmail {
  readonly calls: FakeGmailCall[] = [];
  rewriteMessageIdOnSend = false;
  private readonly mailboxes = new Map<string, FakeMailbox>();
  private failures: Failure[] = [];
  private server!: Server;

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

  // Xóa hộp thư, lời gọi và chuỗi lỗi; máy chủ vẫn chạy để dùng chung cho cả file test.
  reset(): void {
    this.mailboxes.clear();
    this.rewriteMessageIdOnSend = false;
    this.calls.length = 0;
    this.failures = [];
  }

  addMailbox(address: string, options: { token?: string } = {}): FakeMailbox {
    const mailbox = new FakeMailbox(address, options.token);
    this.mailboxes.set(address, mailbox);
    return mailbox;
  }

  mailbox(address: string): FakeMailbox {
    const mailbox = this.mailboxes.get(address);
    if (!mailbox) throw new Error(`FakeGmail không có hộp thư ${address}`);
    return mailbox;
  }

  callCount(operation?: FakeOperation): number {
    return operation === undefined ? this.calls.length : this.calls.filter((call) => call.operation === operation).length;
  }

  // Các lời gọi kế tiếp của `operation` (hoặc mọi thao tác với '*') nhận lần lượt các lỗi này, hết chuỗi thì trả bình thường.
  failNext(operation: FakeOperation | '*', ...steps: FailureStep[]): void {
    this.failures.push({ operation, steps: [...steps] });
  }

  private takeFailure(operation: FakeOperation): FailureStep | undefined {
    const entry = this.failures.find((failure) => failure.steps.length > 0 && (failure.operation === operation || failure.operation === '*'));
    return entry?.steps.shift();
  }

  private handle(req: IncomingMessage, res: ServerResponse, body: string): void {
    const incoming: Incoming = {
      method: req.method ?? 'GET',
      url: new URL(req.url ?? '/', 'http://fake.invalid'),
      headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v])),
      body,
    };
    const { operation, user } = this.classify(incoming);
    const call: FakeGmailCall = {
      operation,
      method: incoming.method,
      path: `${incoming.url.pathname}${incoming.url.search}`,
      user: this.resolveMailbox(user, incoming.headers.authorization)?.address ?? user,
      authorization: incoming.headers.authorization,
      status: 0,
    };
    this.calls.push(call);

    const failure = this.takeFailure(operation);
    const reply = failure ? errorReply(failure.status, failure) : this.dispatch(incoming, operation, user, call);
    call.status = reply.status;

    const isBatch = typeof reply.body === 'string';
    res.writeHead(reply.status, {
      'content-type': isBatch ? (reply.headers?.['content-type'] ?? 'text/plain') : 'application/json; charset=UTF-8',
      ...reply.headers,
    });
    res.end(isBatch ? (reply.body as string) : JSON.stringify(reply.body));
  }

  private classify(incoming: Incoming): { operation: FakeOperation; user: string } {
    const path = incoming.url.pathname.replace(/^\//, '');
    if (incoming.method === 'POST' && /^batch(\/gmail\/v1)?$/.test(path)) return { operation: 'batch', user: 'me' };
    const match = MESSAGES_ROUTE.exec(path);
    if (!match) return { operation: 'unknown', user: 'me' };
    const user = decodeURIComponent(match[2]!);
    const rest = match[3]!;
    if (incoming.method === 'GET' && rest === 'messages') return { operation: 'messages.list', user };
    if (incoming.method === 'POST' && rest === 'messages/send') return { operation: 'messages.send', user };
    if (incoming.method === 'POST' && rest === 'messages/import') return { operation: 'messages.import', user };
    if (incoming.method === 'POST' && /^messages\/[^/]+\/modify$/.test(rest)) return { operation: 'messages.modify', user };
    if (incoming.method === 'GET' && /^messages\/[^/]+\/attachments\/[^/]+$/.test(rest)) return { operation: 'messages.attachments.get', user };
    if (incoming.method === 'GET' && /^messages\/[^/]+$/.test(rest)) return { operation: 'messages.get', user };
    if (incoming.method === 'DELETE' && /^messages\/[^/]+$/.test(rest)) return { operation: 'messages.delete', user };
    if (incoming.method === 'GET' && rest === 'history') return { operation: 'history.list', user };
    if (incoming.method === 'GET' && rest === 'settings/sendAs') return { operation: 'settings.sendAs.list', user };
    if (incoming.method === 'GET' && rest === 'labels') return { operation: 'labels.list', user };
    if (incoming.method === 'POST' && rest === 'labels') return { operation: 'labels.create', user };
    return { operation: 'unknown', user };
  }

  // `me` đi theo token đã gán cho hộp thư; không có thì dùng hộp thư duy nhất.
  private resolveMailbox(user: string, authorization: string | undefined): FakeMailbox | undefined {
    if (user !== 'me') return this.mailboxes.get(user);
    const token = authorization?.replace(/^Bearer\s+/i, '');
    const byToken = token ? [...this.mailboxes.values()].find((mailbox) => mailbox.token === token) : undefined;
    if (byToken) return byToken;
    return this.mailboxes.size === 1 ? [...this.mailboxes.values()][0] : undefined;
  }

  private dispatch(incoming: Incoming, operation: FakeOperation, user: string, call?: FakeGmailCall): Reply {
    if (!incoming.headers.authorization) return errorReply(401);
    if (operation === 'unknown') return errorReply(404, { message: 'Not Found' });
    if (operation === 'batch') return this.batch(incoming, call);
    const mailbox = this.resolveMailbox(user, incoming.headers.authorization);
    if (!mailbox) return user === 'me' ? errorReply(400, { message: 'Không xác định được hộp thư cho me' }) : errorReply(404);

    const rest = MESSAGES_ROUTE.exec(incoming.url.pathname.replace(/^\//, ''))![3]!;
    const params = incoming.url.searchParams;
    switch (operation) {
      case 'messages.list':
        return this.list(mailbox, params);
      case 'messages.get': {
        const message = mailbox.message(decodeURIComponent(rest.split('/')[1]!));
        return message ? { status: 200, body: this.resource(message, params.get('format') ?? 'full', params.getAll('metadataHeaders')) } : errorReply(404);
      }
      case 'messages.delete':
        return mailbox.remove(decodeURIComponent(rest.split('/')[1]!)) ? { status: 204, body: '' } : errorReply(404);
      case 'messages.attachments.get': {
        const [, id, , attachmentId] = rest.split('/');
        const message = mailbox.message(decodeURIComponent(id!));
        if (!message) return errorReply(404);
        const bytes = new Map<string, Buffer>();
        toPayload(parseEntity(message.raw), '', message.id, bytes);
        const found = bytes.get(decodeURIComponent(attachmentId!));
        return found ? { status: 200, body: { size: found.length, data: found.toString('base64url') } } : errorReply(404);
      }
      case 'history.list':
        return this.history(mailbox, params);
      case 'messages.modify': {
        let body: { addLabelIds?: string[]; removeLabelIds?: string[] };
        try {
          body = JSON.parse(incoming.body || '{}');
        } catch {
          return errorReply(400);
        }
        const message = mailbox.changeLabels(decodeURIComponent(rest.split('/')[1]!), body.addLabelIds ?? [], body.removeLabelIds ?? []);
        return message ? { status: 200, body: { id: message.id, threadId: message.threadId, labelIds: message.labelIds } } : errorReply(404);
      }
      case 'messages.send':
      case 'messages.import':
        return this.upload(mailbox, incoming, operation);
      case 'settings.sendAs.list':
        return { status: 200, body: { sendAs: mailbox.sendAs() } };
      case 'labels.list':
        return { status: 200, body: { labels: mailbox.labels() } };
      case 'labels.create': {
        let name: unknown;
        try {
          name = (JSON.parse(incoming.body || '{}') as { name?: unknown }).name;
        } catch {
          return errorReply(400);
        }
        if (typeof name !== 'string' || name === '') return errorReply(400);
        const label = mailbox.createLabel(name);
        return label ? { status: 200, body: label } : errorReply(409, { message: 'Label name exists or conflicts' });
      }
    }
  }

  private list(mailbox: FakeMailbox, params: URLSearchParams): Reply {
    const wanted = params.getAll('labelIds');
    const includeSpamTrash = params.get('includeSpamTrash') === 'true';
    let messageId: string | undefined;
    let subjectPart: string | undefined;
    const q = params.get('q');
    if (q) {
      const byId = /^\s*rfc822msgid:(\S+)\s*$/.exec(q);
      const bySubject = /^\s*subject:(\S+)\s*$/.exec(q);
      if (byId) messageId = normalizeMessageId(byId[1]!);
      else if (bySubject) subjectPart = bySubject[1]!.toLowerCase();
      else return errorReply(400, { message: `FakeGmail chỉ hiểu q = rfc822msgid:<giá trị> hoặc subject:<giá trị>, nhận: ${q}` });
    }
    const matching = mailbox
      .messages()
      .map((message, index) => ({ message, index }))
      .filter(({ message }) => wanted.every((label) => message.labelIds.includes(label)))
      .filter(({ message }) => includeSpamTrash || ['SPAM', 'TRASH'].every((label) => wanted.includes(label) || !message.labelIds.includes(label)))
      .filter(({ message }) => {
        if (subjectPart === undefined) return true;
        return (headerOf(parseEntity(message.raw).headers, 'subject') ?? '').toLowerCase().includes(subjectPart);
      })
      .filter(({ message }) => {
        if (messageId === undefined) return true;
        const header = headerOf(parseEntity(message.raw).headers, 'message-id');
        return header !== undefined && normalizeMessageId(header) === messageId;
      })
      .sort((a, b) => b.message.internalDate - a.message.internalDate || b.index - a.index)
      .map(({ message }) => ({ id: message.id, threadId: message.threadId }));
    const size = Number(params.get('maxResults') ?? 100);
    const offset = Number(params.get('pageToken') ?? 0);
    const page = matching.slice(offset, offset + size);
    return {
      status: 200,
      body: {
        ...(page.length > 0 ? { messages: page } : {}),
        ...(offset + size < matching.length ? { nextPageToken: String(offset + size) } : {}),
        resultSizeEstimate: matching.length,
      },
    };
  }

  private resource(message: FakeMessage, format: string, metadataHeaders: string[]): Record<string, unknown> {
    const entity = parseEntity(message.raw);
    const payload = toPayload(entity, '', message.id);
    const base = {
      id: message.id,
      threadId: message.threadId,
      labelIds: message.labelIds,
      snippet: firstText(payload).replace(/\s+/g, ' ').trim().slice(0, 100),
      historyId: message.historyId,
      internalDate: String(message.internalDate),
      sizeEstimate: Buffer.byteLength(message.raw),
    };
    if (format === 'minimal') return base;
    if (format === 'raw') return { ...base, raw: Buffer.from(message.raw, 'utf8').toString('base64url') };
    if (format === 'metadata') {
      const wanted = metadataHeaders.map((name) => name.toLowerCase());
      const headers = wanted.length === 0 ? entity.headers : entity.headers.filter((h) => wanted.includes(h.name.toLowerCase()));
      return { ...base, payload: { partId: '', mimeType: payload.mimeType, filename: '', headers, body: { size: 0 } } };
    }
    return { ...base, payload };
  }

  private history(mailbox: FakeMailbox, params: URLSearchParams): Reply {
    const start = params.get('startHistoryId');
    if (!start || !/^\d+$/.test(start)) return errorReply(400, { message: 'Thiếu startHistoryId' });
    const records = mailbox.historySince(Number(start), params.getAll('historyTypes'));
    if (!records) return errorReply(404);
    const size = Number(params.get('maxResults') ?? 100);
    const offset = Number(params.get('pageToken') ?? 0);
    const page = records.slice(offset, offset + size).map((record) => {
      const strip = (items: { id: string; threadId: string; labelIds: string[]; all?: string[] }[] | undefined, withLabels: boolean) =>
        items?.map((item) => ({ message: { id: item.id, threadId: item.threadId, labelIds: withLabels ? item.all ?? item.labelIds : item.labelIds }, ...(withLabels ? { labelIds: item.labelIds } : {}) }));
      const messagesAdded = strip(record.messagesAdded, false);
      const labelsAdded = strip(record.labelsAdded, true);
      const labelsRemoved = strip(record.labelsRemoved, true);
      const touched = [...(record.messagesAdded ?? []), ...(record.labelsAdded ?? []), ...(record.labelsRemoved ?? [])];
      return {
        id: String(record.id),
        messages: [...new Map(touched.map((item) => [item.id, { id: item.id, threadId: item.threadId }])).values()],
        ...(messagesAdded ? { messagesAdded } : {}),
        ...(labelsAdded ? { labelsAdded } : {}),
        ...(labelsRemoved ? { labelsRemoved } : {}),
      };
    });
    return {
      status: 200,
      body: {
        ...(page.length > 0 ? { history: page } : {}),
        ...(offset + size < records.length ? { nextPageToken: String(offset + size) } : {}),
        historyId: mailbox.historyId,
      },
    };
  }

  // send và import nhận ba dạng thân: message/rfc822 (uploadType=media), multipart/related (metadata JSON + message/rfc822), hoặc JSON {raw}.
  private upload(mailbox: FakeMailbox, incoming: Incoming, operation: 'messages.send' | 'messages.import'): Reply {
    const contentType = incoming.headers['content-type'] ?? '';
    let raw: string | undefined;
    let metadata: { labelIds?: string[]; threadId?: string } = {};
    try {
      if (/^message\/rfc822/i.test(contentType)) raw = incoming.body;
      else if (/^multipart\/related/i.test(contentType)) {
        const parts = splitMultipart(incoming.body, paramOf(contentType, 'boundary') ?? '');
        if (parts.length !== 2) return errorReply(400, { message: 'multipart/related cần đúng hai phần' });
        metadata = JSON.parse(parseEntity(parts[0]!).body || '{}');
        raw = parseEntity(parts[1]!).body;
      } else {
        const json = JSON.parse(incoming.body || '{}') as { raw?: string; labelIds?: string[]; threadId?: string };
        metadata = json;
        if (json.raw) raw = Buffer.from(json.raw, 'base64url').toString('utf8');
      }
    } catch {
      return errorReply(400, { message: 'Thân yêu cầu không hợp lệ' });
    }
    if (!raw) return errorReply(400, { message: 'Thiếu nội dung thư' });

    const options = { ...(metadata.threadId ? { threadId: metadata.threadId } : {}) };
    if (operation === 'messages.send') {
      const sentRaw = this.rewriteMessageIdOnSend ? raw.replace(/^Message-ID:.*$/im, `Message-ID: <CA${randomUUID().replace(/-/g, '')}@mail.gmail.com>`) : raw;
      const message = mailbox.add(sentRaw, ['SENT'], options);
      mailbox.sent.push(message);
      return { status: 200, body: { id: message.id, threadId: message.threadId, labelIds: message.labelIds } };
    }
    const dateHeader = headerOf(parseEntity(raw).headers, 'date');
    const parsedDate = dateHeader ? Date.parse(dateHeader) : Number.NaN;
    const internalDate = incoming.url.searchParams.get('internalDateSource') === 'dateHeader' && !Number.isNaN(parsedDate) ? parsedDate : undefined;
    const message = mailbox.add(raw, metadata.labelIds ?? [], { ...options, ...(internalDate === undefined ? {} : { internalDate }) });
    return { status: 200, body: { id: message.id, threadId: message.threadId, labelIds: message.labelIds } };
  }

  // Một lệnh batch gồm tối đa 100 lời gọi con (giới hạn của Gmail); mỗi phần con xử lý như lời gọi riêng nhưng không tính vào calls.
  private batch(incoming: Incoming, call: FakeGmailCall | undefined): Reply {
    const boundary = paramOf(incoming.headers['content-type'], 'boundary');
    if (!boundary) return errorReply(400, { message: 'Thiếu boundary' });
    const parts = splitMultipart(incoming.body, boundary);
    if (call) call.batchParts = parts.length;
    if (parts.length === 0 || parts.length > 100) return errorReply(400, { message: 'Một lệnh batch có từ 1 đến 100 lời gọi' });

    const answerBoundary = `batch_${randomUUID().replaceAll('-', '')}`;
    const answers = parts.map((part, index) => {
      const entity = parseEntity(part);
      const contentId = (headerOf(entity.headers, 'content-id') ?? `<${index}>`).replace(/^<|>$/g, '');
      const requestLine = entity.body.trimStart().split(/\r?\n/)[0] ?? '';
      const parsed = /^(\w+)\s+(\S+)\s+HTTP\/1\.1$/.exec(requestLine);
      let reply: Reply;
      if (!parsed) reply = errorReply(400);
      else {
        const inner: Incoming = {
          method: parsed[1]!,
          url: new URL(parsed[2]!, 'http://fake.invalid'),
          headers: { authorization: incoming.headers.authorization },
          body: '',
        };
        const { operation, user } = this.classify(inner);
        // failNext áp cả cho lời gọi con: Gmail trả 429 hay 503 cho từng phần tử của batch, phần còn lại vẫn đạt.
        const failure = this.takeFailure(operation);
        reply = failure ? errorReply(failure.status, failure) : this.dispatch(inner, operation, user);
      }
      return (
        `--${answerBoundary}\r\nContent-Type: application/http\r\nContent-ID: <response-${contentId}>\r\n\r\n` +
        `HTTP/1.1 ${reply.status} ${STATUS_TEXT[reply.status] ?? 'Error'}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(reply.body)}\r\n`
      );
    });
    return {
      status: 200,
      body: `${answers.join('')}--${answerBoundary}--\r\n`,
      headers: { 'content-type': `multipart/mixed; boundary=${answerBoundary}` },
    };
  }
}
