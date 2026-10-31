import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import type { GmailMailboxRef, GmailMessage, GmailPayload } from '../google/gmail-mail.types';
import { GOOGLE_FLOW } from '../google/google-flow';
import { parseAddressList } from '../mail-index/address';
import { requireAliasAddress } from './mail-alias';
import { displayName } from './thread-row';

const logger = createLogger().child({ component: 'mail' });

// SPEC-3/R-09, DSN-1/API-61, API-62: lỗi Google (hay chưa có client Google) là lỗi tạm thời 503, không bao giờ biến thành hội thoại rỗng.
const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);

// DSN-1/API-61: tên và kích thước và kiểu của một đính kèm; `id` là partId của part trong cấu trúc thư (tham chiếu tải của TK-43 dựng trên cặp id thư và id này).
export interface AttachmentInfo {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface SenderInfo {
  name: string;
  address: string;
}

// Thư thu gọn: người gửi, thời gian, snippet (SPEC-3/R-09). Thư mở rộng thêm To, Cc, tiêu đề, nội dung và đính kèm. Mọi giá trị chuỗi do người gửi
// kiểm soát là văn bản thuần (SPEC-3/R-22): trình duyệt chỉ hiện dạng text.
export interface ThreadMessage {
  id: string;
  // Thư alias đã gửi (cờ sent_by_alias): giao diện gắn nhãn "Sent".
  sent: boolean;
  expanded: boolean;
  // Thời điểm hub nhận (internalDate, ms), không phải header Date.
  internalDate: number;
  sender: SenderInfo;
  snippet: string;
  to?: string[];
  cc?: string[];
  date?: string;
  subject?: string;
  content?: string;
  attachments?: AttachmentInfo[];
}

export interface ThreadDetail {
  threadId: string;
  messages: ThreadMessage[];
}

export interface MessageBody {
  id: string;
  content: string;
  attachments: AttachmentInfo[];
}

interface StateRow {
  id: string;
  internal_date: string;
  sent_by_alias: boolean;
  hub: string;
}

const headerValue = (message: GmailMessage, name: string): string =>
  message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? '';

const sender = (message: GmailMessage): SenderInfo => {
  const from = headerValue(message, 'From');
  return { name: displayName(from), address: parseAddressList(from)[0] ?? '' };
};

const addressesOf = (message: GmailMessage, name: string): string[] => parseAddressList(headerValue(message, name));

// Part là đính kèm khi có tên tệp hoặc attachmentId, ở mọi độ sâu của cấu trúc (SPEC-3/R-20).
const isAttachment = (part: GmailPayload): boolean => (part.filename ?? '') !== '' || (part.body?.attachmentId ?? '') !== '';

// SPEC-3/R-20: duyệt đệ quy mọi part; partId lấy từ Gmail, thiếu thì dùng đường dẫn chỉ số.
export function listAttachments(payload: GmailPayload | undefined, path = ''): AttachmentInfo[] {
  if (!payload) return [];
  const own = isAttachment(payload)
    ? [{ id: payload.partId ?? path, name: payload.filename ?? '', size: payload.body?.size ?? 0, mimeType: payload.mimeType ?? '' }]
    : [];
  return [...own, ...(payload.parts ?? []).flatMap((part, index) => listAttachments(part, path === '' ? `${index}` : `${path}.${index}`))];
}

// SPEC-3/R-21 (bước đầu của TK-13): bản văn bản thuần đầu tiên không phải đính kèm có nội dung sau trim, không có thì snippet của Google.
// Nhánh HTML đã làm sạch (SPEC-3/R-22, DSN-1/RZ-65, RZ-66) thuộc TK-14: không bao giờ trả mã HTML thô nên tới lúc đó thư chỉ có HTML hiện snippet.
function textOf(part: GmailPayload): string | undefined {
  if (isAttachment(part)) return undefined;
  if ((part.mimeType ?? '').toLowerCase() === 'text/plain' && part.body?.data !== undefined) {
    const text = Buffer.from(part.body.data, 'base64url').toString('utf8');
    if (text.trim() !== '') return text;
  }
  for (const child of part.parts ?? []) {
    const found = textOf(child);
    if (found !== undefined) return found;
  }
  return undefined;
}
export const contentOf = (message: GmailMessage): string => (message.payload ? textOf(message.payload) : undefined) ?? message.snippet ?? '';

// DSN-1/CMP-06, API-61, API-62. Quyền sở hữu của id đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); dịch vụ vẫn chỉ đọc thư có
// dòng trạng thái của chính alias nên không đường nào lộ thư của alias khác.
@Injectable()
export class ThreadDetailService {
  // Client Gmail do GoogleModule cung cấp (nối vào ứng dụng thuộc PLAN-3): chưa có thì trả 503.
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  // Thư của alias trong hội thoại từ cũ tới mới; thư `focus` hoặc mới nhất mở rộng (SPEC-3/R-09).
  async thread(session: Session, threadId: string, focus?: string): Promise<ThreadDetail> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn và lời gọi Google.
    requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
    const { rows } = await this.pool.query<StateRow>(
      `SELECT m.id, m.internal_date, s.sent_by_alias, h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND m.thread_id = $2 AND s.view <> 'purged'
        ORDER BY m.internal_date, m.id`,
      [session.accountId, threadId],
    );
    // Không còn thư nào của alias (tồn tại ở guard nhưng mất ngay sau đó) hoặc focus không phải thư của alias trong hội thoại này: cùng 404 (SPEC-3/R-04).
    const first = rows[0];
    if (!first) throw aliasObjectNotFound();
    const open = focus === undefined ? rows[rows.length - 1]! : rows.find((row) => row.id === focus);
    if (!open) throw aliasObjectNotFound();
    if (!this.client) throw unavailable();

    const ref: GmailMailboxRef = { flow: GOOGLE_FLOW.hub, mailbox: first.hub };
    const collapsed = rows.filter((row) => row.id !== open.id);
    try {
      // DSN-1/RZ-74: một messages.get format=full cho thư mở rộng và một lệnh batch metadata cho các thư thu gọn, chạy song song.
      const [full, summaries] = await Promise.all([
        this.client.getMessageFull(ref, open.id),
        collapsed.length === 0 ? [] : this.client.batchGetMetadata(ref, collapsed.map((row) => row.id), ['From', 'Date']),
      ]);
      const summary = new Map<string, GmailMessage>();
      for (const item of summaries) {
        if ('error' in item) throw item.error;
        summary.set(item.id, item.message);
      }
      return {
        threadId,
        messages: rows.map((row): ThreadMessage => {
          const base = { id: row.id, sent: row.sent_by_alias, internalDate: Number(row.internal_date) };
          if (row.id === open.id) {
            return {
              ...base,
              expanded: true,
              sender: sender(full),
              snippet: full.snippet ?? '',
              to: addressesOf(full, 'To'),
              cc: addressesOf(full, 'Cc'),
              date: headerValue(full, 'Date'),
              subject: headerValue(full, 'Subject'),
              content: contentOf(full),
              attachments: listAttachments(full.payload),
            };
          }
          const message = summary.get(row.id);
          if (!message) throw new Error('Lệnh batch metadata thiếu thư');
          return { ...base, expanded: false, sender: sender(message), snippet: message.snippet ?? '' };
        }),
      };
    } catch (error) {
      logger.warn({ err: error }, 'Tải hội thoại từ Google thất bại');
      throw unavailable();
    }
  }

  // DSN-1/API-62: nội dung một thư thu gọn khi bấm mở.
  async body(session: Session, messageId: string): Promise<MessageBody> {
    requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
    const { rows } = await this.pool.query<{ hub: string }>(
      `SELECT h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
        WHERE s.alias_id = $1 AND s.gmail_message_id = $2 AND s.view <> 'purged'`,
      [session.accountId, messageId],
    );
    if (!rows[0]) throw aliasObjectNotFound();
    if (!this.client) throw unavailable();
    try {
      const full = await this.client.getMessageFull({ flow: GOOGLE_FLOW.hub, mailbox: rows[0].hub }, messageId);
      return { id: messageId, content: contentOf(full), attachments: listAttachments(full.payload) };
    } catch (error) {
      logger.warn({ err: error }, 'Tải nội dung thư từ Google thất bại');
      throw unavailable();
    }
  }
}
