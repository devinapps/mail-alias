import type { GmailMessage } from '../google/gmail-mail.types';
import { extractAddresses, parseAddressList, sameAddress } from '../mail-index/address';
import type { MailView } from './mail-view';
import type { ThreadIndexRow } from './thread-list.repository';
import { decodeSnippet } from './snippet-text';

// SPEC-3/R-07: mỗi dòng hiện tối đa ba tên người gửi rồi "+N"; chính alias hiện là "tôi".
export const SENDER_LIMIT = 3;
export const SELF_NAME = 'tôi';
// SPEC-3/R-08: dòng Sent hiện ba người nhận To rồi "+N".
export const RECIPIENT_LIMIT = 3;
// DSN-1/RZ-51: metadataHeaders của lệnh batch. "To" cho dòng Sent (DSN-1/RZ-52); Cc và Bcc không bao giờ được xin.
export const METADATA_HEADERS = ['Subject', 'From', 'To'] as const;

export interface ThreadSender {
  name: string;
  isSelf: boolean;
}

// Dòng danh sách trả cho trình duyệt (DSN-1/API-60). `internalDate` là thời điểm hub nhận của thư mới nhất của alias trong view
// (SPEC-3/R-07, không phải header Date); web tính thời gian đã qua và ngày từ đó.
export interface ThreadRow {
  threadId: string;
  internalDate: number;
  subject: string;
  snippet: string;
  senders: ThreadSender[];
  // "+N": số người gửi còn lại sau ba tên đầu.
  moreSenders: number;
  // Chỉ đếm thư của alias ở view đang xem (SPEC-3/R-05).
  messageCount: number;
  unread: boolean;
  // Chỉ có ở view Sent (SPEC-3/R-08): dòng hiện "To:" các địa chỉ này thay cho người gửi; `moreRecipients` là "+N". Không bao giờ có Cc, Bcc.
  recipients?: string[];
  moreRecipients?: number;
}

// Thư của alias trả lời không nằm ở view Inbox nhưng vẫn góp tên "tôi" (SPEC-3/AC-92): chỉ cần id và thời điểm.
export interface SentReply {
  id: string;
  internalDate: number;
}

interface Participant {
  // Khóa để mỗi người chỉ đếm một lần: địa chỉ đã chuẩn hóa.
  key: string;
  name: string;
  isSelf: boolean;
}

const headerValue = (message: GmailMessage, name: string): string =>
  message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? '';

// Thư có thể có nhiều header To; địa chỉ tách bằng parseAddressList và đã chuẩn hóa (SPEC-3/R-02).
const toAddresses = (message: GmailMessage): string[] =>
  extractAddresses((message.payload?.headers ?? []).filter((header) => header.name.toLowerCase() === 'to').map((header) => header.value));

// Phần tên hiển thị của một header From: chuỗi trong ngoặc kép (bỏ quoted-pair) hoặc phần trước "<"; rỗng nếu không có.
export function displayName(from: string): string {
  const text = from.trim();
  if (text.startsWith('"')) {
    let name = '';
    for (let i = 1; i < text.length; i += 1) {
      const ch = text.charAt(i);
      if (ch === '\\' && i + 1 < text.length) {
        i += 1;
        name += text.charAt(i);
      } else if (ch === '"') {
        return name.trim();
      } else {
        name += ch;
      }
    }
    return '';
  }
  const angle = text.indexOf('<');
  return angle > 0 ? text.slice(0, angle).trim() : '';
}

// `alias` đã normalizeAddress; sameAddress không trim nên địa chỉ phải được tách bằng parseAddressList trước khi so (SPEC-3/R-02).
function participantOf(message: GmailMessage, alias: string): Participant {
  const from = headerValue(message, 'From');
  const address = parseAddressList(from)[0];
  if (address === undefined) return { key: `raw:${from.trim()}`, name: from.trim(), isSelf: false };
  const isSelf = sameAddress(address, alias);
  return { key: address, name: isSelf ? SELF_NAME : displayName(from) || address, isSelf };
}

// Dựng một dòng từ dòng chỉ mục (số thư, chưa đọc, thời điểm) và metadata Gmail của các thư trong view; `sentReplies` là thư alias
// đã gửi trong hội thoại. Người gửi xếp từ thư cũ tới mới, mỗi người một lần.
export function buildThreadRow(
  index: ThreadIndexRow,
  fetched: ReadonlyMap<string, GmailMessage>,
  sentReplies: readonly SentReply[],
  alias: string,
): ThreadRow {
  const timeline: Array<{ id: string; internalDate: number; participant: Participant; to: string[] }> = [];
  for (const id of index.messageIds) {
    const message = fetched.get(id);
    if (message) timeline.push({ id, internalDate: Number(message.internalDate ?? 0), participant: participantOf(message, alias), to: toAddresses(message) });
  }
  for (const reply of sentReplies) {
    timeline.push({ id: reply.id, internalDate: reply.internalDate, participant: { key: alias, name: SELF_NAME, isSelf: true }, to: [] });
  }
  timeline.sort((left, right) => left.internalDate - right.internalDate || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

  const seen = new Map<string, Participant>();
  for (const { participant } of timeline) if (!seen.has(participant.key)) seen.set(participant.key, participant);
  const people = [...seen.values()];
  // SPEC-3/R-08: người nhận To xếp từ thư cũ tới mới, mỗi người một lần.
  const recipients = [...new Set(timeline.flatMap(({ to }) => to))];

  const latest = fetched.get(index.messageIds[0] ?? '');
  return {
    threadId: index.threadId,
    internalDate: index.internalDate,
    subject: latest ? headerValue(latest, 'Subject') : '',
    snippet: decodeSnippet(latest?.snippet),
    senders: people.slice(0, SENDER_LIMIT).map(({ name, isSelf }) => ({ name, isSelf })),
    moreSenders: Math.max(0, people.length - SENDER_LIMIT),
    messageCount: index.messageIds.length,
    unread: index.unread,
    recipients: recipients.slice(0, RECIPIENT_LIMIT),
    moreRecipients: Math.max(0, recipients.length - RECIPIENT_LIMIT),
  };
}

// Hình dạng dòng theo view. SPEC-3/R-08, DSN-1/RZ-52: Sent hiện "To:" thay cho người gửi và không bao giờ có dấu chưa đọc; các view khác
// không trả người nhận (header To chỉ dùng cho Sent).
export function rowForView(row: ThreadRow, view: MailView): ThreadRow {
  const { recipients, moreRecipients, ...rest } = row;
  if (view !== 'sent') return rest;
  return { ...rest, senders: [], moreSenders: 0, unread: false, recipients: recipients ?? [], moreRecipients: moreRecipients ?? 0 };
}
