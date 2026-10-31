import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import {
  DEFAULT_GMAIL_BASE_URL,
  DEFAULT_GMAIL_TIMEOUT_MS,
  GMAIL_MAIL_CLIENT_OPTIONS,
  GmailApiError,
  type GmailMailboxRef,
  type GmailMailClientOptions,
} from '../google/gmail-mail.client';
import { GoogleAuthService } from '../google/google-auth.service';
import { GOOGLE_FLOW } from '../google/google-flow';
import { GOOGLE_SCOPES } from '../google/scopes';
import type { HubRef } from './history-processor';

// PLAN-4/TK-08, DSN-1/CMP-07: đăng ký và gia hạn users.watch. DSN-1 không nêu thời hạn nên các hằng dưới đây là hiểu biết về tài liệu Gmail
// (không phải nguồn của repo): watch hết hạn sau tối đa 7 ngày và Google khuyên gọi lại mỗi ngày.

export const MAIL_INDEX_CLOCK = Symbol('MAIL_INDEX_CLOCK');
export interface MailIndexClock {
  now(): Date;
}

// Cổng tới hai lời gọi Gmail mà GmailMailClient (PLAN-4/TK-02) chưa có: users.getProfile (mốc history hiện tại của hộp thư) và users.watch.
export interface GmailWatchApi {
  getProfile(ref: GmailMailboxRef): Promise<{ historyId: string }>;
  watch(ref: GmailMailboxRef, request: { topicName: string }): Promise<{ historyId: string; expiration: Date }>;
}
export const GMAIL_WATCH_API = Symbol('GMAIL_WATCH_API');

export interface GmailWatchOptions {
  // Tên đầy đủ của Pub/Sub topic (projects/<project>/topics/<topic>). DSN-1/DM-37 chưa có khóa cấu hình cho nó: thiếu thì không đăng ký watch.
  topicName?: string;
}
export const GMAIL_WATCH_OPTIONS = Symbol('GMAIL_WATCH_OPTIONS');

// Gia hạn khi watch còn không quá chừng này: với watch sống 7 ngày, tức là gọi lại khoảng mỗi ngày như Google khuyên.
export const WATCH_RENEW_BEFORE_MS = 6 * 24 * 60 * 60 * 1000;

// Cùng cách xin token và gọi HTTP như GmailMailClient (cổng mạo danh chạy ở mỗi lần xin, token không giữ lại), cho hai lời gọi còn thiếu.
@Injectable()
export class HttpGmailWatchApi implements GmailWatchApi {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly doFetch: typeof fetch;

  constructor(
    @Inject(GoogleAuthService) private readonly auth: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(GMAIL_MAIL_CLIENT_OPTIONS) options: GmailMailClientOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? DEFAULT_GMAIL_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_GMAIL_TIMEOUT_MS;
    this.doFetch = options.fetch ?? fetch;
  }

  async getProfile(ref: GmailMailboxRef): Promise<{ historyId: string }> {
    const body = await this.call(ref, 'profile', { method: 'GET' });
    return { historyId: historyIdOf(body) };
  }

  async watch(ref: GmailMailboxRef, request: { topicName: string }): Promise<{ historyId: string; expiration: Date }> {
    const body = await this.call(ref, 'watch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topicName: request.topicName }),
    });
    const expiration = new Date(Number((body as { expiration?: unknown }).expiration));
    if (Number.isNaN(expiration.getTime())) throw new GmailApiError(200, 'invalid_response');
    return { historyId: historyIdOf(body), expiration };
  }

  private async call(ref: GmailMailboxRef, path: string, init: { method: string; headers?: Record<string, string>; body?: string }): Promise<object> {
    const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: GOOGLE_SCOPES.gmail_modify });
    let status: number;
    let text: string;
    try {
      const response = await this.doFetch(`${this.baseUrl}/gmail/v1/users/me/${path}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${token}` },
        // Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = response.status;
      text = await response.text();
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new GmailApiError(0, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
    }
    // Không đưa thân phản hồi vào lỗi (có thể mang dữ liệu hộp thư, SPEC-4/R-17).
    if (status < 200 || status >= 300) throw new GmailApiError(status, `http_${status}`);
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed;
    } catch {
      // rơi xuống invalid_response
    }
    throw new GmailApiError(status, 'invalid_response');
  }
}

function historyIdOf(body: object): string {
  const value = (body as { historyId?: unknown }).historyId;
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d{1,19}$/.test(text)) throw new GmailApiError(200, 'invalid_response');
  return text;
}

export type WatchOutcome = 'renewed' | 'not_due' | 'no_topic';

@Injectable()
export class WatchService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(GMAIL_WATCH_API) private readonly api: GmailWatchApi,
    @Inject(GMAIL_WATCH_OPTIONS) private readonly options: GmailWatchOptions,
    @Inject(MAIL_INDEX_CLOCK) private readonly clock: MailIndexClock,
  ) {}

  // Đăng ký watch cho hub chưa có, gia hạn khi sắp hết hạn. Chỉ ghi watch_expires_at: historyId mà users.watch trả KHÔNG thay mốc đã lưu
  // (thư tới giữa mốc đã lưu và mốc của watch sẽ bị bỏ sót), nên hub phải có mốc từ đồng bộ toàn hub trước (SyncService).
  async renewIfDue(hub: HubRef): Promise<WatchOutcome> {
    const topicName = this.options.topicName;
    if (topicName === undefined || topicName === '') return 'no_topic';
    const { rows } = await this.pool.query<{ watch_expires_at: Date | null }>('SELECT watch_expires_at FROM mail_sync_cursor WHERE hub_id = $1', [hub.id]);
    const cursor = rows[0];
    if (!cursor) throw new Error('Hub chưa có mốc history: đồng bộ toàn hub trước khi đăng ký users.watch');
    const now = this.clock.now();
    if (cursor.watch_expires_at !== null && cursor.watch_expires_at.getTime() - now.getTime() > WATCH_RENEW_BEFORE_MS) return 'not_due';

    const { expiration } = await this.api.watch({ flow: GOOGLE_FLOW.hub, mailbox: hub.address }, { topicName });
    await this.pool.query('UPDATE mail_sync_cursor SET watch_expires_at = $2, updated_at = $3 WHERE hub_id = $1', [hub.id, expiration, now]);
    return 'renewed';
  }
}
