import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AliasCalendarRepository } from '../calendar/alias-calendar/alias-calendar.repository';
import { CalendarReadService, type EventAttachment, eventAttachments } from '../calendar/calendar-read.service';
import { readMessageInvitation } from '../calendar/invitation-target.service';
import { CalendarClient } from '../google/calendar.client';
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
import { withInlineImages } from './html-sanitizer';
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

// SPEC-8/R-25 (1.0.0), DSN-2/API-11: dữ liệu thẻ lời mời đầu thư.
export interface InvitationEventInfo {
  id: string;
  isOrganizer: boolean;
  isGuest: boolean;
  myResponse: string | null;
  meet: { code: string; joinUrl: string } | null;
}

// DSN-2/API-11: thẻ lời mời của thư mở rộng; title, start null khi dữ liệu lịch không đọc được.
export interface InvitationCard {
  title: string | null;
  start: string | null;
  end: string | null;
  allDay: boolean;
  location: string | null;
  organizer: string | null;
  organizerIsAlias: boolean;
  cancelled: boolean;
  messageId: string;
  event: InvitationEventInfo | null;
  // SPEC-5/R-20, DSN-2/API-11: tệp của sự kiện đã có trên lịch alias (chưa hủy), lọc host Google; rỗng khi chưa có.
  attachments: EventAttachment[];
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
const isCalendarPart = (part: GmailPayload): boolean =>
  CALENDAR_TYPES.has((part.mimeType ?? '').toLowerCase()) || (part.filename ?? '').toLowerCase().endsWith('.ics');

// Part theo id của listAttachments (partId của Gmail, thiếu thì đường dẫn chỉ số).
function partsById(payload: GmailPayload | undefined, path = '', out = new Map<string, GmailPayload>()): Map<string, GmailPayload> {
  if (!payload) return out;
  out.set(payload.partId ?? path, payload);
  (payload.parts ?? []).forEach((part, index) => partsById(part, path === '' ? `${index}` : `${path}.${index}`, out));
  return out;
}

// SPEC-5/R-21 (PLAN-6/RZ-23): phần lịch cùng tên và nội dung giống hệt (SHA-256) chỉ còn một thẻ, ưu tiên text/calendar, không thì phần đầu.
// Chỉ nạp byte khi có từ hai phần lịch cùng tên, nên thư thường không tốn thêm lời gọi Gmail.
export async function attachmentsOf(payload: GmailPayload | undefined, load: (attachmentId: string) => Promise<Buffer>): Promise<AttachmentInfo[]> {
  const list = listAttachments(payload);
  const parts = partsById(payload);
  const byName = new Map<string, AttachmentInfo[]>();
  for (const item of list) {
    const part = parts.get(item.id);
    if (part && isCalendarPart(part)) byName.set(item.name, [...(byName.get(item.name) ?? []), item]);
  }
  const dropped = new Set<string>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const byHash = new Map<string, AttachmentInfo[]>();
    for (const item of group) {
      const body = parts.get(item.id)?.body;
      const bytes = body?.data !== undefined ? Buffer.from(body.data, 'base64url') : body?.attachmentId !== undefined ? await load(body.attachmentId) : null;
      if (bytes === null) continue;
      const hash = createHash('sha256').update(bytes).digest('hex');
      byHash.set(hash, [...(byHash.get(hash) ?? []), item]);
    }
    for (const same of byHash.values()) {
      const keep = same.find((item) => item.mimeType.toLowerCase() === 'text/calendar') ?? same[0]!;
      for (const item of same) if (item !== keep) dropped.add(item.id);
    }
  }
  return list.filter((item) => !dropped.has(item.id));
}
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

// SPEC-3/R-37, DSN-1/RZ-105: ảnh inline của chính thư. Phần có Content-ID, được `img src="cid:…"` trong HTML của thư trỏ tới, có magic bytes PNG, JPEG hay
// GIF và tối đa 1 MB thì thành data URL (kiểu theo magic bytes, không theo kiểu khai báo) và bị loại khỏi danh sách đính kèm; phần khác ở lại như R-20.
export const INLINE_IMAGE_MAX_BYTES = 1_048_576;

function imageMime(bytes: Buffer): string | undefined {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const head = bytes.subarray(0, 6).toString('latin1');
  return head === 'GIF87a' || head === 'GIF89a' ? 'image/gif' : undefined;
}

const contentIdOf = (part: GmailPayload): string | undefined => {
  const value = part.headers?.find((header) => header.name.toLowerCase() === 'content-id')?.value.trim().replace(/^<|>$/g, '');
  return value === undefined || value === '' ? undefined : value;
};

// Mọi cid mà thẻ img trong phần HTML của thư trỏ tới.
function referencedCids(payload: GmailPayload | undefined, found = new Set<string>()): Set<string> {
  if (!payload) return found;
  if ((payload.mimeType ?? '').toLowerCase() === 'text/html' && payload.body?.data !== undefined) {
    const html = Buffer.from(payload.body.data, 'base64url').toString('utf8');
    for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
      const src = /\ssrc\s*=\s*(?:"\s*cid:([^"]*)"|'\s*cid:([^']*)'|cid:([^\s>]+))/i.exec(tag);
      const raw = src?.[1] ?? src?.[2] ?? src?.[3];
      if (raw === undefined) continue;
      try {
        found.add(decodeURIComponent(raw.trim().replace(/^<|>$/g, '')));
      } catch {
        found.add(raw.trim().replace(/^<|>$/g, ''));
      }
    }
  }
  for (const part of payload.parts ?? []) referencedCids(part, found);
  return found;
}

interface InlineCandidate {
  cid: string;
  id: string;
  part: GmailPayload;
}
function inlineCandidates(payload: GmailPayload | undefined, wanted: Set<string>, path = ''): InlineCandidate[] {
  if (!payload) return [];
  const cid = contentIdOf(payload);
  const own = cid !== undefined && wanted.has(cid) && (payload.parts ?? []).length === 0 ? [{ cid, id: payload.partId ?? path, part: payload }] : [];
  return [...own, ...(payload.parts ?? []).flatMap((part, index) => inlineCandidates(part, wanted, path === '' ? `${index}` : `${path}.${index}`))];
}

interface InlineImages {
  // Content-ID -> data URL.
  images: Map<string, string>;
  // partId các phần đã thành ảnh tại chỗ, bị loại khỏi `attachments`.
  consumed: Set<string>;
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
    @Optional() private readonly calendarClient?: CalendarClient,
    @Optional() private readonly calendars?: AliasCalendarRepository,
    @Optional() private readonly calendarRead?: CalendarReadService,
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
    // SPEC-8/N-04 (DSN-2/IC-08): mỗi tệp đính kèm tải một lần cho đọc lời mời, ảnh inline và bỏ trùng; các việc chạy song song.
    const attachmentBytes = new Map<string, Promise<Buffer>>();
    const loadAttachment = (attachmentId: string): Promise<Buffer> => {
      let bytes = attachmentBytes.get(attachmentId);
      if (bytes === undefined) attachmentBytes.set(attachmentId, (bytes = this.client!.getAttachment(ref, open, attachmentId)));
      return bytes;
    };
    const [invitation, opened] = await Promise.all([this.invitation(ref, session.accountId, alias, full, loadAttachment), this.display(full, loadAttachment)]);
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
              ...opened,
            };
          }
          const message = summary.get(row.id);
          if (!message) throw new Error('Lệnh batch metadata thiếu thư');
          return { ...base, expanded: false, sender: sender(message), snippet: decodeSnippet(message.snippet) };
        }),
    };
  }

  // SPEC-8/R-25, DSN-2/API-11, CMP-10: thư mở rộng gửi tới alias (To, Cc) có phần text/calendar → thẻ lời mời.
  private async invitation(ref: GmailMailboxRef, accountId: string, alias: string, full: GmailMessage, loadAttachment?: (attachmentId: string) => Promise<Buffer>): Promise<InvitationCard | null> {
    const recipients = [...addressesOf(full, 'To'), ...addressesOf(full, 'Cc')];
    if (!hasCalendarPart(full.payload) || !recipients.some((address) => sameAddress(address, alias))) return null;
    const event = await readMessageInvitation(this.client!, ref, full, this.config.company.timezone, loadAttachment);
    const empty = { end: null, allDay: false, location: null, organizer: null, organizerIsAlias: false, cancelled: false, event: null, attachments: [] };
    if (event === null) return { title: null, start: null, messageId: full.id, ...empty };
    const zone = this.config.company.timezone;
    const timeOf = (time: typeof event.start): string => (time.allDay ? time.date : zoned(zone, time.instant));
    const organizer = event.organizer.email === '' ? null : event.organizer.email;
    const card: InvitationCard = {
      ...empty,
      title: event.summary,
      start: timeOf(event.start),
      end: timeOf(event.end),
      allDay: event.start.allDay,
      location: event.location,
      organizer,
      organizerIsAlias: organizer !== null && sameAddress(organizer, alias),
      cancelled: event.method === 'CANCEL',
      messageId: full.id,
    };
    if (card.cancelled) return card;
    const onCalendar = await this.onCalendar(ref, accountId, alias, event.uid);
    if (onCalendar.cancelled) return { ...card, ...onCalendar, attachments: [] };
    // SPEC-5/R-20 (3.0.0, SRC-98): chip lấy từ ATTACH của tệp lịch trong chính thư, lọc host như SPEC-8/R-27, bỏ trùng tên và link.
    const files = eventAttachments({ attachments: event.attachments.map(({ title, mimeType, fileUrl }) => ({ fileUrl, title, ...(mimeType === null ? {} : { mimeType }) })) }).filter(
      (file, index, all) => all.findIndex((other) => other.title === file.title && other.url === file.url) === index,
    );
    return { ...card, ...onCalendar, attachments: files };
  }

  // SPEC-8/R-25, SPEC-5/R-20: chỉ đọc sự kiện đã có trên lịch alias theo iCalUID; không tạo lịch, không đồng bộ. Đã hủy thì cancelled, không tệp.
  // Lỗi Calendar không làm hỏng việc mở thư: thẻ dùng dữ liệu của lời mời (SPEC-8/AC-120).
  private async onCalendar(ref: GmailMailboxRef, accountId: string, alias: string, uid: string): Promise<Pick<InvitationCard, 'cancelled' | 'event'>> {
    const none = { cancelled: false, event: null };
    if (!this.calendarClient || !this.calendars || !this.calendarRead) return none;
    const calendarId = await this.calendars.calendarId(accountId);
    if (calendarId === null) return none;
    try {
      const { items } = await this.calendarClient.listEvents(ref, calendarId, { iCalUID: uid, singleEvents: false, showDeleted: true });
      const found = items.find((item) => item.recurringEventId === undefined) ?? items[0];
      if (found === undefined) return none;
      if (found.status === 'cancelled') return { cancelled: true, event: null };
      const detail = await this.calendarRead.invitationFlags(accountId, calendarId, alias, found);
      return {
        cancelled: false,
        event: { id: found.id, isOrganizer: detail.isOrganizer, isGuest: detail.isGuest, myResponse: detail.myResponse, meet: detail.meet === null ? null : { code: detail.meet.code, joinUrl: detail.meet.joinUrl } },
      };
    } catch (error) {
      logger.warn({ err: error }, 'Đọc sự kiện của lời mời thất bại');
      return none;
    }
  }

  // Nội dung và đính kèm của thư mở rộng, đã áp ảnh inline (SPEC-3/R-37, DSN-1/RZ-106). Ảnh không tải được thì coi như không hợp lệ: nó ở lại danh sách đính kèm.
  // Đính kèm vẫn qua attachmentsOf (bỏ trùng phần lịch, SPEC-5/R-21) và dùng chung bộ tải của request (SPEC-8/N-04).
  private async display(message: GmailMessage, load: (attachmentId: string) => Promise<Buffer>): Promise<MessageContent & { attachments: AttachmentInfo[] }> {
    const inline: InlineImages = { images: new Map(), consumed: new Set() };
    for (const { cid, id, part } of inlineCandidates(message.payload, referencedCids(message.payload))) {
      if (inline.images.has(cid) || (part.body?.size ?? 0) > INLINE_IMAGE_MAX_BYTES) continue;
      let bytes: Buffer | undefined;
      if (part.body?.data !== undefined) bytes = Buffer.from(part.body.data, 'base64url');
      else if (part.body?.attachmentId) {
        try {
          bytes = await load(part.body.attachmentId);
        } catch (error) {
          logger.warn({ err: error }, 'Tải ảnh inline từ Google thất bại');
        }
      }
      const mime = bytes && bytes.length <= INLINE_IMAGE_MAX_BYTES ? imageMime(bytes) : undefined;
      if (!bytes || !mime) continue;
      inline.images.set(cid, `data:${mime};base64,${bytes.toString('base64')}`);
      inline.consumed.add(id);
    }
    const attachments = await attachmentsOf(message.payload, load);
    return {
      ...withInlineImages(inline.images, () => selectContent(message)),
      attachments: attachments.filter((attachment) => !inline.consumed.has(attachment.id)),
    };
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
      const load = (attachmentId: string) => this.client!.getAttachment(ref, messageId, attachmentId);
      const [invitation, opened] = await Promise.all([this.invitation(ref, session.accountId, alias, full, load), this.display(full, load)]);
      return { id: messageId, ...opened, ...(invitation === null ? {} : { invitation }) };
    } catch (error) {
      logger.warn({ err: error }, 'Tải nội dung thư từ Google thất bại');
      throw unavailable();
    }
  }
}
