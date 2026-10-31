import type { GoogleAccessRequest, GoogleAuthService } from './google-auth.service';

// DSN-1/CMP-05, DSN-1/IC-06: dịch lỗi Google (Directory, Groups Settings, Gmail settings) sang lỗi có tên. Lớp client KHÔNG phân loại lỗi mức hub
// (DSN-1/RZ-87): lỗi chỉ mang (status, reason); người gọi tự quyết. Lỗi của cổng mạo danh (ImpersonationDeniedError) và của việc lấy token
// (GoogleTokenError) đi qua client nguyên vẹn, không bao giờ bị đổi thành lớp ở đây.

// Chỉ định danh ngắn của Google mới làm `reason`: notFound, duplicate, rateLimitExceeded, ... hoặc network_error, timeout, invalid_response.
const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const RATE_LIMIT_REASONS: ReadonlySet<string> = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded']);
const MAX_DETAIL_LENGTH = 200;

export interface GoogleApiErrorFields {
  status: number;
  reason: string;
  retryAfterSeconds?: number;
  detail?: string;
}

// Lỗi của một lời gọi Google: `status` là mã HTTP (0 khi không có phản hồi HTTP: lỗi mạng hay hết hạn), `reason` là định danh ngắn,
// `retryAfterSeconds` từ header Retry-After. `detail` là câu thông điệp của Google đã bỏ ký tự điều khiển và cắt còn 200 ký tự, dành cho người
// gọi cần khớp câu (DSN-1/RZ-27: send-as chỉ thử lại "sendAsEmail is not a valid user or group"); nó không nằm trong `message` nên không
// vào log hay phản hồi HTTP. Directory, Groups Settings và Gmail settings không mang nội dung thư. Không có `cause`, không có thân phản hồi.
export class GoogleApiError extends Error {
  readonly status: number;
  readonly reason: string;
  readonly retryAfterSeconds?: number;
  readonly detail?: string;

  constructor(fields: GoogleApiErrorFields) {
    super(`Google request failed (${fields.status} ${fields.reason})`);
    this.name = new.target.name;
    this.status = fields.status;
    this.reason = fields.reason;
    if (fields.retryAfterSeconds !== undefined) this.retryAfterSeconds = fields.retryAfterSeconds;
    if (fields.detail !== undefined) this.detail = fields.detail;
  }
}

// 404: tài nguyên không có (đọc lại sau khi xóa trả lỗi này là "đã mất", DSN-1/RZ-27).
export class GoogleNotFoundError extends GoogleApiError {}
// 409: tài nguyên đã có (không bao giờ coi là thành công, DSN-1/IC-06; người gọi tra bên giữ).
export class GoogleConflictError extends GoogleApiError {}
// 429, hoặc 403 với reason hạn mức (rateLimitExceeded, userRateLimitExceeded, quotaExceeded, dailyLimitExceeded).
export class GoogleRateLimitError extends GoogleApiError {}
// 401 và 403 còn lại: quyền hay thông tin đăng nhập bị từ chối.
export class GoogleForbiddenError extends GoogleApiError {}
// 400 và các 4xx còn lại: yêu cầu bị Google từ chối.
export class GoogleBadRequestError extends GoogleApiError {}
// 5xx, lỗi mạng, hết hạn (status 0), phản hồi không đọc được (invalid_response): Google chưa trả lời được.
export class GoogleUnavailableError extends GoogleApiError {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

// Ký tự điều khiển (kể cả xuống dòng) thành khoảng trắng.
function withoutControlChars(text: string): string {
  return Array.from(text, (char) => ((char.codePointAt(0) as number) < 0x20 || char === '\u007f' ? ' ' : char)).join('');
}

// Google trả { error: { code, message, status, errors: [{ reason, message }] } }.
function parseErrorBody(body: unknown): { reason?: string; detail?: string } {
  const error = isRecord(body) ? body.error : undefined;
  if (!isRecord(error)) return {};
  const first = Array.isArray(error.errors) ? (error.errors[0] as unknown) : undefined;
  const reason = [isRecord(first) ? first.reason : undefined, error.status].find(
    (candidate): candidate is string => typeof candidate === 'string' && SAFE_REASON.test(candidate),
  );
  const message = typeof error.message === 'string' ? error.message : isRecord(first) && typeof first.message === 'string' ? first.message : undefined;
  const detail = message === undefined ? undefined : withoutControlChars(message).trim().slice(0, MAX_DETAIL_LENGTH);
  return { ...(reason === undefined ? {} : { reason }), ...(detail ? { detail } : {}) };
}

function retryAfterOf(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  return Number(value.trim());
}

export function translateGoogleError(status: number, headers: Headers, text: string): GoogleApiError {
  const { reason = `http_${status}`, detail } = parseErrorBody(safeJson(text));
  const retryAfterSeconds = retryAfterOf(headers);
  const fields: GoogleApiErrorFields = {
    status,
    reason,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    ...(detail === undefined ? {} : { detail }),
  };
  if (status === 404) return new GoogleNotFoundError(fields);
  if (status === 409) return new GoogleConflictError(fields);
  if (status === 429 || (status === 403 && RATE_LIMIT_REASONS.has(reason))) return new GoogleRateLimitError(fields);
  if (status === 401 || status === 403) return new GoogleForbiddenError(fields);
  if (status >= 500) return new GoogleUnavailableError(fields);
  return new GoogleBadRequestError(fields);
}

export function invalidResponseError(status: number): GoogleUnavailableError {
  return new GoogleUnavailableError({ status, reason: 'invalid_response' });
}

function transportError(error: unknown): GoogleUnavailableError {
  const name = (error as { name?: unknown } | null)?.name;
  return new GoogleUnavailableError({ status: 0, reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error' });
}

export interface GoogleTransport {
  auth: Pick<GoogleAuthService, 'getAccessToken'>;
  doFetch: typeof fetch;
  timeoutMs: number;
}

export interface GoogleCall {
  access: GoogleAccessRequest;
  url: string;
  method?: string;
  body?: unknown;
}

export interface GoogleResponse {
  status: number;
  text: string;
}

// Một lời gọi Google: token xin mới ở MỖI lời gọi qua GoogleAuthService (cổng mạo danh chạy trước, lỗi của nó đi qua nguyên vẹn, chưa có
// yêu cầu mạng nào), token chỉ sống trong phạm vi hàm này (DSN-1/IC-03). Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
export async function callGoogle(transport: GoogleTransport, call: GoogleCall): Promise<GoogleResponse> {
  const token = await transport.auth.getAccessToken(call.access);
  let status: number;
  let headers: Headers;
  let text: string;
  try {
    const response = await transport.doFetch(call.url, {
      method: call.method ?? 'GET',
      headers: { authorization: `Bearer ${token}`, ...(call.body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      redirect: 'error',
      signal: AbortSignal.timeout(transport.timeoutMs),
    });
    status = response.status;
    headers = response.headers;
    text = await response.text();
  } catch (error) {
    throw transportError(error);
  }
  if (status < 200 || status >= 300) throw translateGoogleError(status, headers, text);
  return { status, text };
}

// Thân JSON dạng đối tượng; 204 hay thân rỗng khi `allowEmpty` (xóa) thì trả undefined.
export async function callGoogleJson<T>(transport: GoogleTransport, call: GoogleCall, options: { allowEmpty?: false }): Promise<T>;
export async function callGoogleJson(transport: GoogleTransport, call: GoogleCall, options: { allowEmpty: true }): Promise<undefined>;
export async function callGoogleJson(transport: GoogleTransport, call: GoogleCall, options: { allowEmpty?: boolean }): Promise<unknown> {
  const result = await callGoogle(transport, call);
  if (options.allowEmpty === true && result.text.trim() === '') return undefined;
  const parsed = safeJson(result.text);
  if (!isRecord(parsed)) throw invalidResponseError(result.status);
  return parsed;
}
