import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { readMessageInvitation } from '../calendar/invitation-target.service';
import { CONFIG } from '../common/config/config.module';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailApiError, GmailMailClient } from '../google/gmail-mail.client';
import type { GmailMailboxRef, GmailMessage, GmailPayload } from '../google/gmail-mail.types';
import { GOOGLE_FLOW } from '../google/google-flow';
import { parseAddressList, sameAddress } from '../mail-index/address';
import { requireAliasAddress } from './mail-alias';
import type { MailView } from './mail-view';
import { isAttachment, selectContent, type MessageContent } from './message-content';
import { VIEW_FILTER } from './thread-list.repository';
import { displayName } from './thread-row';
import { decodeSnippet } from './snippet-text';

// Xuất để test bắt dòng cảnh báo thư mồ côi.
export const logger = createLogger().child({ component: 'mail' });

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
  // 'html': `content` là HTML đã làm sạch ở server (SPEC-3/R-22); 'text': văn bản thuần (hay snippet), trình duyệt hiện dạng text (SPEC-3/R-21).
  contentType?: MessageContent['contentType'];
  attachments?: AttachmentInfo[];
}

// DSN-2/API-11: thẻ lời mời của thư mở rộng; title, start null khi dữ liệu lịch không đọc được.
export interface InvitationCard {
  title: string | null;
  start: string | null;
  messageId: string;
}

export interface ThreadDetail {
  threadId: string;
  messages: ThreadMessage[];
  invitation?: InvitationCard;
}

export interface MessageBody {
  id: string;
  invitation?: InvitationCard;
  content: string;
  contentType: MessageContent['contentType'];
  attachments: AttachmentInfo[];
}

// Số id thư mồ côi tối đa ghi vào dòng cảnh báo tổng.
const MAX_LOGGED_ORPHAN_IDS = 5;

const isNotFound = (error: unknown): boolean => error instanceof GmailApiError && error.status === 404;

interface LoadedThread {
  // Id thư mở rộng và nội dung đầy đủ của nó.
  open: string;
  full: GmailMessage;
  summary: Map<string, GmailMessage>;
  orphans: Set<string>;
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

// SPEC-3/R-20: duyệt đệ quy mọi part; partId lấy từ Gmail, thiếu thì dùng đường dẫn chỉ số.
export function listAttachments(payload: GmailPayload | undefined, path = ''): AttachmentInfo[] {
  if (!payload) return [];
  const own = isAttachment(payload)
    ? [{ id: payload.partId ?? path, name: payload.filename ?? '', size: payload.body?.size ?? 0, mimeType: payload.mimeType ?? '' }]
    : [];
  return [...own, ...(payload.parts ?? []).flatMap((part, index) => listAttachments(part, path === '' ? `${index}` : `${path}.${index}`))];
}

const CALENDAR_TYPES = new Set(['text/calendar', 'application/ics']);
const hasCalendarPart = (part: GmailPayload | undefined): boolean =>
  part !== undefined &&
  (CALENDAR_TYPES.has((part.mimeType ?? '').toLowerCase()) || (part.filename ?? '').toLowerCase().endsWith('.ics') || (part.parts ?? []).some(hasCalendarPart));

// Thời điểm ISO theo múi giờ `timeZone`, dạng RFC 3339 kèm độ lệch (2026-11-12T10:00:00+07:00).
function zoned(timeZone: string, iso: string): string {
  const ms = Date.parse(iso);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  const local = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const offset = Math.round((Date.parse(`${local}Z`) - Math.floor(ms / 1000) * 1000) / 60_000);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

// DSN-1/CMP-06, API-61, API-62. Quyền sở hữu của id đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); dịch vụ vẫn chỉ đọc thư có
// dòng trạng thái của chính alias nên không đường nào lộ thư của alias khác.
@Injectable()
export class ThreadDetailService {
  // Client Gmail do GoogleModule cung cấp (nối vào ứng dụng thuộc PLAN-3): chưa có thì trả 503.
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  // Thư của alias trong hội thoại ở view đang mở, từ cũ tới mới; thư `focus` hoặc mới nhất mở rộng (SPEC-3/R-09). Dựng từ thư của view theo VIEW_FILTER
  // như danh sách (purged không thuộc view nào; thư đã xóa không hiện lại ở Inbox khi có thư trả lời mới). Riêng Inbox thêm thư alias đã gửi còn hoạt động
  // (active và sent_by_alias, chủ dự án quyết, SPEC-3/AC-18: thư gửi xen vào hội thoại Inbox với nhãn Sent); số thư của dòng danh sách Inbox không đổi.
  async thread(session: Session, threadId: string, view: MailView, focus?: string): Promise<ThreadDetail> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn và lời gọi Google.
    const alias = requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
    const { rows } = await this.pool.query<StateRow>(
      `SELECT m.id, m.internal_date, s.sent_by_alias, h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND m.thread_id = $2 AND (${VIEW_FILTER[view]}${view === 'inbox' ? " OR (s.view = 'active' AND s.sent_by_alias)" : ''})
        ORDER BY m.internal_date, m.id`,
      [session.accountId, threadId],
    );
    // Không còn thư nào của alias ở view này (hội thoại chỉ có thư ở view khác, hay mất ngay sau guard) hoặc focus không phải thư của view trong hội thoại
    // này: cùng 404 (SPEC-3/R-04).
    const first = rows[0];
    if (!first) throw aliasObjectNotFound();
    if (focus !== undefined && !rows.some((row) => row.id === focus)) throw aliasObjectNotFound();
    if (!this.client) throw unavailable();

    const ref: GmailMailboxRef = { flow: GOOGLE_FLOW.hub, mailbox: first.hub };
    let loaded: LoadedThread | null;
    try {
      loaded = await this.load(ref, rows, focus);
    } catch (error) {
      logger.warn({ err: error }, 'Tải hội thoại từ Google thất bại');
      throw unavailable();
    }
    // Mọi thư đều mồ côi (Gmail không còn): ẩn như danh sách (SPEC-3/R-09 phụ, chủ dự án quyết), cùng 404 với id không tồn tại.
    if (!loaded) throw aliasObjectNotFound();
    const { open, full, summary, orphans } = loaded;
    // Một dòng tổng, chỉ mang số lượng và id thư (không địa chỉ).
    if (orphans.size > 0) logger.warn({ orphanCount: orphans.size, messageIds: [...orphans].slice(0, MAX_LOGGED_ORPHAN_IDS) }, 'Thư có trong chỉ mục nhưng Gmail không còn, bỏ qua');
    const invitation = await this.invitation(ref, alias, full);
    return {
      threadId,
      ...(invitation === null ? {} : { invitation }),
      messages: rows
        .filter((row) => !orphans.has(row.id))
        .map((row): ThreadMessage => {
          const base = { id: row.id, sent: row.sent_by_alias, internalDate: Number(row.internal_date) };
          if (row.id === open) {
            return {
              ...base,
              expanded: true,
              sender: sender(full),
              snippet: decodeSnippet(full.snippet),
              to: addressesOf(full, 'To'),
              cc: addressesOf(full, 'Cc'),
              date: headerValue(full, 'Date'),
              subject: headerValue(full, 'Subject'),
              ...selectContent(full),
              attachments: listAttachments(full.payload),
            };
          }
          const message = summary.get(row.id);
          if (!message) throw new Error('Lệnh batch metadata thiếu thư');
          return { ...base, expanded: false, sender: sender(message), snippet: decodeSnippet(message.snippet) };
        }),
    };
  }

  // SPEC-8/R-25, DSN-2/API-11, CMP-10: thư mở rộng gửi tới alias (To, Cc) có phần text/calendar → thẻ lời mời.
  private async invitation(ref: GmailMailboxRef, alias: string, full: GmailMessage): Promise<InvitationCard | null> {
    const recipients = [...addressesOf(full, 'To'), ...addressesOf(full, 'Cc')];
    if (!hasCalendarPart(full.payload) || !recipients.some((address) => sameAddress(address, alias))) return null;
    const event = await readMessageInvitation(this.client!, ref, full, this.config.company.timezone);
    if (event === null) return { title: null, start: null, messageId: full.id };
    const start = event.start.allDay ? event.start.date : zoned(this.config.company.timezone, event.start.instant);
    return { title: event.summary, start, messageId: full.id };
  }

  // DSN-1/RZ-74: một messages.get format=full cho thư mở rộng và một lệnh batch metadata cho các thư thu gọn, chạy song song. Thư mồ côi (chỉ mục còn,
  // Gmail 404 cho riêng thư đó) bị bỏ; thư mở rộng mồ côi thì mở rộng chuyển sang thư còn sống mới nhất. Lỗi khác 404 của từng thư và lỗi cả batch
  // ném ra (503 ở người gọi). Trả null khi mọi thư đều mồ côi.
  private async load(ref: GmailMailboxRef, rows: StateRow[], focus?: string): Promise<LoadedThread | null> {
    const wanted = focus === undefined ? rows[rows.length - 1]! : rows.find((row) => row.id === focus)!;
    const collapsed = rows.filter((row) => row.id !== wanted.id);
    const [fullOrMissing, summaries] = await Promise.all([
      this.client!.getMessageFull(ref, wanted.id).catch((error: unknown) => {
        if (isNotFound(error)) return null;
        throw error;
      }),
      collapsed.length === 0 ? [] : this.client!.batchGetMetadata(ref, collapsed.map((row) => row.id), ['From', 'Date']),
    ]);
    const orphans = new Set<string>();
    const summary = new Map<string, GmailMessage>();
    for (const item of summaries) {
      if (!('error' in item)) summary.set(item.id, item.message);
      else if (isNotFound(item.error)) orphans.add(item.id);
      else throw item.error;
    }
    if (fullOrMissing) return { open: wanted.id, full: fullOrMissing, summary, orphans };
    orphans.add(wanted.id);
    // Thư mở rộng mồ côi: thử lần lượt thư còn sống mới nhất (đã có ở batch), thư nào cũng 404 thì thư đó mồ côi nốt.
    for (const row of [...collapsed].reverse()) {
      if (orphans.has(row.id)) continue;
      try {
        return { open: row.id, full: await this.client!.getMessageFull(ref, row.id), summary, orphans };
      } catch (error) {
        if (!isNotFound(error)) throw error;
        orphans.add(row.id);
      }
    }
    return null;
  }

  // DSN-1/API-62: nội dung một thư thu gọn khi bấm mở.
  async body(session: Session, messageId: string): Promise<MessageBody> {
    const alias = requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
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
      const ref: GmailMailboxRef = { flow: GOOGLE_FLOW.hub, mailbox: rows[0].hub };
      const full = await this.client.getMessageFull(ref, messageId);
      // DSN-2/API-11: thư thu gọn mở sau cũng có thẻ lời mời.
      const invitation = await this.invitation(ref, alias, full);
      return { id: messageId, ...selectContent(full), attachments: listAttachments(full.payload), ...(invitation === null ? {} : { invitation }) };
    } catch (error) {
      logger.warn({ err: error }, 'Tải nội dung thư từ Google thất bại');
      throw unavailable();
    }
  }
}
