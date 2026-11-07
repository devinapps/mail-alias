import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { GoogleAuthService } from './google-auth.service';
import type {
  GmailBatchItem,
  GmailHistoryOptions,
  GmailHistoryPage,
  GmailImportOptions,
  GmailListOptions,
  GmailListPage,
  GmailMailboxRef,
  GmailMailClientOptions,
  GmailMessage,
  GmailMessageRef,
  GmailModifyOptions,
  GmailSendAs,
  GmailSendOptions,
} from './gmail-mail.types';
import { GOOGLE_SCOPES } from './scopes';

export type {
  GmailBatchItem,
  GmailMailboxRef,
  GmailMailClientOptions,
  GmailMessage,
  GmailMessageRef,
} from './gmail-mail.types';

// Label người dùng của hộp thư (users.labels); chỉ các trường mà mail dùng.
export interface GmailLabel {
  id: string;
  name: string;
  type?: string;
}

export const GMAIL_MAIL_CLIENT_OPTIONS = Symbol('GMAIL_MAIL_CLIENT_OPTIONS');

export const DEFAULT_GMAIL_BASE_URL = 'https://gmail.googleapis.com';
export const DEFAULT_GMAIL_TIMEOUT_MS = 30_000;
// Giới hạn của Gmail cho một lệnh batch.
export const GMAIL_BATCH_LIMIT = 100;

// Chỉ định danh ngắn của Google mới làm `reason`: notFound, rateLimitExceeded, PERMISSION_DENIED, ...
const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
// Ký tự phá cú pháp của q (khoảng trắng, nháy, ngoặc, dấu gạch ngược) hoặc ký tự điều khiển.
const UNSAFE_QUERY_VALUE = /[\s"(){}<>\\\u0000-\u001f\u007f]/;

// Lỗi của một lời gọi Gmail, chỉ mang trường đã kiểm: `status` là mã HTTP (0 khi không có phản hồi HTTP: lỗi mạng hay hết hạn),
// `reason` là định danh ngắn (notFound, forbidden, rateLimitExceeded, ... hoặc network_error, timeout, invalid_response),
// `retryAfterSeconds` từ header Retry-After. Không có message hay thân phản hồi của Google (có thể mang nội dung thư, SPEC-4/R-17),
// không có `cause`. Client KHÔNG phân loại lỗi mức hub (DSN-1/RZ-87): người gọi tự quyết theo (status, reason).
export class GmailApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Gmail request failed (${status} ${reason})`);
    this.name = 'GmailApiError';
  }
}

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

interface HttpResult {
  status: number;
  headers: Headers;
  text: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

// Gmail trả { error: { code, message, status, errors: [{ reason }] } }.
function reasonOf(body: unknown, status: number): string {
  const error = isRecord(body) ? body.error : undefined;
  if (isRecord(error)) {
    const first = Array.isArray(error.errors) ? (error.errors[0] as unknown) : undefined;
    const candidates = [isRecord(first) ? first.reason : undefined, error.status];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && SAFE_REASON.test(candidate)) return candidate;
    }
  }
  return `http_${status}`;
}

function retryAfterOf(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  return Number(value.trim());
}

function errorFrom(status: number, headers: Headers, text: string): GmailApiError {
  return new GmailApiError(status, reasonOf(safeJson(text), status), retryAfterOf(headers));
}

// DSN-1/CMP-05, DSN-1/IC-03: client Gmail cho mail. Mỗi lời gọi xin token theo scope từ GoogleAuthService (cổng mạo danh chạy ở MỖI lần
// xin); client không giữ token, không cache, không log. Lỗi ImpersonationDeniedError và GoogleTokenError đi qua nguyên vẹn.
// Token gắn với hộp thư được mạo danh nên mọi đường dẫn dùng `users/me`: không thể đọc hộp thư khác với hộp thư đã qua cổng.
// Mọi thao tác dùng scope gmail.modify (đủ cho list, get, history, modify, send, import và đọc send-as).
@Injectable()
export class GmailMailClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly doFetch: typeof fetch;

  constructor(
    @Inject(GoogleAuthService) private readonly auth: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(GMAIL_MAIL_CLIENT_OPTIONS) options: GmailMailClientOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? DEFAULT_GMAIL_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_GMAIL_TIMEOUT_MS;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new Error('GmailMailClient: timeoutMs must be a positive number');
    }
    this.doFetch = options.fetch ?? fetch;
  }

  async listMessages(ref: GmailMailboxRef, options: GmailListOptions = {}): Promise<GmailListPage> {
    const body = await this.json<{ messages?: GmailMessageRef[]; nextPageToken?: string; resultSizeEstimate?: number }>(
      ref,
      this.url('messages', {
        labelIds: options.labelIds,
        q: options.q,
        maxResults: options.maxResults,
        pageToken: options.pageToken,
        includeSpamTrash: options.includeSpamTrash,
      }),
    );
    return {
      messages: body.messages ?? [],
      ...(body.nextPageToken === undefined ? {} : { nextPageToken: body.nextPageToken }),
      ...(body.resultSizeEstimate === undefined ? {} : { resultSizeEstimate: body.resultSizeEstimate }),
    };
  }

  // metadataHeaders bỏ trống thì Gmail trả mọi header.
  getMessageMetadata(ref: GmailMailboxRef, id: string, metadataHeaders?: readonly string[]): Promise<GmailMessage> {
    return this.json(ref, this.url(`messages/${encodeURIComponent(id)}`, { format: 'metadata', metadataHeaders }));
  }

  getMessageFull(ref: GmailMailboxRef, id: string): Promise<GmailMessage> {
    return this.json(ref, this.url(`messages/${encodeURIComponent(id)}`, { format: 'full' }));
  }

  // PLAN-4/TK-55: byte RFC 5322 nguyên vẹn của một thư (format=raw), để chép sang hộp thư khác bằng import.
  async getMessageRaw(ref: GmailMailboxRef, id: string): Promise<Buffer> {
    const body = await this.json<{ raw?: unknown }>(ref, this.url(`messages/${encodeURIComponent(id)}`, { format: 'raw' }));
    if (typeof body.raw !== 'string') throw new GmailApiError(200, 'invalid_response');
    return Buffer.from(body.raw, 'base64url');
  }

  // PLAN-3/TK-58, DSN-1/RZ-39: messages.delete xóa hẳn một thư (không qua Trash), dùng cho thư thử của chuyển đổi.
  async deleteMessage(ref: GmailMailboxRef, id: string): Promise<void> {
    await this.http(ref, this.url(`messages/${encodeURIComponent(id)}`), { method: 'DELETE' });
  }

  // PLAN-4/TK-55: labels.list và labels.create (nhãn người dùng, vd. "Imported" khi alias trở lại hộp thư thật).
  async listLabels(ref: GmailMailboxRef): Promise<GmailLabel[]> {
    const body = await this.json<{ labels?: GmailLabel[] }>(ref, this.url('labels'));
    return body.labels ?? [];
  }

  createLabel(ref: GmailMailboxRef, name: string): Promise<GmailLabel> {
    return this.json(ref, this.url('labels'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, labelListVisibility: 'labelShow', messageListVisibility: 'show' }),
    });
  }

  // PLAN-4/TK-43: byte của một đính kèm (Gmail trả base64url trong JSON). Cùng cổng mạo danh như mọi lời gọi khác. Toàn bộ tệp nằm trong bộ nhớ:
  // Gmail không có dạng luồng cho endpoint này, và trần đính kèm là 25 MB.
  async getAttachment(ref: GmailMailboxRef, messageId: string, attachmentId: string): Promise<Buffer> {
    const body = await this.json<{ data?: unknown }>(
      ref,
      this.url(`messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`),
    );
    if (typeof body.data !== 'string') throw new GmailApiError(200, 'invalid_response');
    return Buffer.from(body.data, 'base64url');
  }

  // Một lệnh batch cho mỗi nhóm tối đa 100 thư (giới hạn của Gmail); kết quả theo đúng thứ tự `ids`. Lỗi của từng thư là phần tử
  // có `error`; lệnh batch hỏng cả lệnh thì ném GmailApiError.
  async batchGetMetadata(
    ref: GmailMailboxRef,
    ids: readonly string[],
    metadataHeaders?: readonly string[],
  ): Promise<GmailBatchItem<GmailApiError>[]> {
    const results: GmailBatchItem<GmailApiError>[] = [];
    for (let start = 0; start < ids.length; start += GMAIL_BATCH_LIMIT) {
      results.push(...(await this.batchChunk(ref, ids.slice(start, start + GMAIL_BATCH_LIMIT), metadataHeaders)));
    }
    return results;
  }

  listHistory(ref: GmailMailboxRef, options: GmailHistoryOptions): Promise<GmailHistoryPage> {
    return this.json(
      ref,
      this.url('history', {
        startHistoryId: options.startHistoryId,
        historyTypes: options.historyTypes,
        labelId: options.labelId,
        maxResults: options.maxResults,
        pageToken: options.pageToken,
      }),
    );
  }

  modifyMessage(ref: GmailMailboxRef, id: string, options: GmailModifyOptions): Promise<GmailMessage> {
    return this.json(ref, this.url(`messages/${encodeURIComponent(id)}/modify`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ addLabelIds: options.addLabelIds ?? [], removeLabelIds: options.removeLabelIds ?? [] }),
    });
  }

  // Gửi thư RFC 5322 thô (đã dựng sẵn) dạng upload multipart: metadata JSON rồi message/rfc822, byte nguyên vẹn.
  sendMessage(ref: GmailMailboxRef, raw: string | Uint8Array, options: GmailSendOptions = {}): Promise<GmailMessage> {
    return this.upload(ref, 'messages/send', { uploadType: 'multipart' }, raw, {
      ...(options.threadId === undefined ? {} : { threadId: options.threadId }),
    });
  }

  importMessage(ref: GmailMailboxRef, raw: string | Uint8Array, options: GmailImportOptions = {}): Promise<GmailMessage> {
    return this.upload(
      ref,
      'messages/import',
      { uploadType: 'multipart', internalDateSource: options.internalDateSource, neverMarkSpam: options.neverMarkSpam },
      raw,
      {
        ...(options.labelIds === undefined ? {} : { labelIds: options.labelIds }),
        ...(options.threadId === undefined ? {} : { threadId: options.threadId }),
      },
    );
  }

  async listSendAs(ref: GmailMailboxRef): Promise<GmailSendAs[]> {
    const body = await this.json<{ sendAs?: GmailSendAs[] }>(ref, this.url('settings/sendAs'));
    return body.sendAs ?? [];
  }

  // Tìm thư theo header Message-ID trong Sent (kể cả đã vào Trash: dùng để biết một thư đã gửi hay chưa). `messageId` có hoặc không có
  // dấu ngoặc nhọn; giá trị có ký tự phá cú pháp q bị từ chối trước khi gọi Google.
  async findSentByMessageId(ref: GmailMailboxRef, messageId: string): Promise<GmailMessageRef[]> {
    const bare = messageId.trim().replace(/^<(.*)>$/s, '$1');
    if (bare === '' || UNSAFE_QUERY_VALUE.test(bare)) throw new RangeError('Message-ID is not a valid search value');
    const page = await this.listMessages(ref, { labelIds: ['SENT'], q: `rfc822msgid:${bare}`, includeSpamTrash: true });
    return page.messages;
  }

  private url(path: string, query: Query = {}): string {
    return this.withQuery(`${this.baseUrl}/gmail/v1/users/me/${path}`, query);
  }

  private withQuery(url: string, query: Query): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      for (const item of typeof value === 'object' ? value : [String(value)]) params.append(key, item);
    }
    const text = params.toString();
    return text === '' ? url : `${url}?${text}`;
  }

  private async json<T>(ref: GmailMailboxRef, url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {}): Promise<T> {
    const result = await this.http(ref, url, init);
    const parsed = safeJson(result.text);
    if (!isRecord(parsed)) throw new GmailApiError(result.status, 'invalid_response');
    return parsed as T;
  }

  private async upload(
    ref: GmailMailboxRef,
    path: string,
    query: Query,
    raw: string | Uint8Array,
    metadata: Record<string, unknown>,
  ): Promise<GmailMessage> {
    const boundary = `mail_${randomUUID().replaceAll('-', '')}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n`),
      typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    return this.json(ref, this.withQuery(`${this.baseUrl}/upload/gmail/v1/users/me/${path}`, query), {
      method: 'POST',
      headers: { 'content-type': `multipart/related; boundary=${boundary}` },
      body,
    });
  }

  private async batchChunk(
    ref: GmailMailboxRef,
    ids: readonly string[],
    metadataHeaders: readonly string[] | undefined,
  ): Promise<GmailBatchItem<GmailApiError>[]> {
    const boundary = `batch_${randomUUID().replaceAll('-', '')}`;
    const parts = ids.map((id, index) => {
      const path = this.withQuery(`/gmail/v1/users/me/messages/${encodeURIComponent(id)}`, { format: 'metadata', metadataHeaders });
      return `--${boundary}\r\nContent-Type: application/http\r\nContent-ID: <item-${index}>\r\n\r\nGET ${path} HTTP/1.1\r\n\r\n`;
    });
    const result = await this.http(ref, `${this.baseUrl}/batch/gmail/v1`, {
      method: 'POST',
      headers: { 'content-type': `multipart/mixed; boundary=${boundary}` },
      body: `${parts.join('')}--${boundary}--\r\n`,
    });

    const answerBoundary = /boundary="?([^";\s]+)"?/i.exec(result.headers.get('content-type') ?? '')?.[1];
    if (answerBoundary === undefined) throw new GmailApiError(result.status, 'invalid_response');
    const answers = new Map<number, GmailBatchItem<GmailApiError>>();
    for (const segment of result.text.split(`--${answerBoundary}`).slice(1)) {
      if (segment.startsWith('--')) break;
      const item = parseBatchPart(segment, ids);
      if (item !== undefined) answers.set(item.index, item.value);
    }
    return ids.map((id, index) => answers.get(index) ?? { id, error: new GmailApiError(result.status, 'invalid_response') });
  }

  // Token xin mới ở mỗi lời gọi và chỉ sống trong phạm vi hàm này.
  private async http(
    ref: GmailMailboxRef,
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array },
  ): Promise<HttpResult> {
    const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: GOOGLE_SCOPES.gmail_modify });
    let status: number;
    let headers: Headers;
    let text: string;
    try {
      const response = await this.doFetch(url, {
        method: init.method ?? 'GET',
        headers: { ...init.headers, authorization: `Bearer ${token}` },
        body: init.body as BodyInit | undefined,
        // Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = response.status;
      headers = response.headers;
      text = await response.text();
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new GmailApiError(0, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
    }
    if (status < 200 || status >= 300) throw errorFrom(status, headers, text);
    return { status, headers, text };
  }
}

// Một phần của phản hồi batch: header phần (Content-ID `<response-item-N>`), rồi thông điệp HTTP con (dòng trạng thái, header, thân JSON).
function parseBatchPart(segment: string, ids: readonly string[]): { index: number; value: GmailBatchItem<GmailApiError> } | undefined {
  const outer = splitHead(segment.replace(/^\r?\n/, ''));
  const contentId = /^content-id:\s*<?response-item-(\d+)>?\s*$/im.exec(outer.head);
  const index = contentId === null ? undefined : Number(contentId[1]);
  const id = index === undefined ? undefined : ids[index];
  if (index === undefined || id === undefined) return undefined;

  const inner = splitHead(outer.body);
  const status = Number(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(inner.head)?.[1]);
  const headers = new Headers();
  for (const line of inner.head.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
  }
  const body = inner.body.trim();
  if (!Number.isInteger(status)) return { index, value: { id, error: new GmailApiError(0, 'invalid_response') } };
  if (status < 200 || status >= 300) return { index, value: { id, error: errorFrom(status, headers, body) } };
  const parsed = safeJson(body);
  if (!isRecord(parsed)) return { index, value: { id, error: new GmailApiError(status, 'invalid_response') } };
  return { index, value: { id, message: parsed as unknown as GmailMessage } };
}

function splitHead(text: string): { head: string; body: string } {
  const split = /\r?\n\r?\n/.exec(text);
  return split === null ? { head: text, body: '' } : { head: text.slice(0, split.index), body: text.slice(split.index + split[0].length) };
}
