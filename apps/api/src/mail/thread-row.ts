import type { GmailMessage } from '../google/gmail-mail.types';
import { parseAddressList, sameAddress } from '../mail-index/address';
import type { ThreadIndexRow } from './thread-list.repository';

// SPEC-3/R-07: mỗi dòng hiện tối đa ba tên người gửi rồi "+N"; chính alias hiện là "tôi".
export const SENDER_LIMIT = 3;
export const SELF_NAME = 'tôi';
// DSN-1/RZ-51: metadataHeaders của lệnh batch.
export const METADATA_HEADERS = ['Subject', 'From'] as const;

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
  const timeline: Array<{ id: string; internalDate: number; participant: Participant }> = [];
  for (const id of index.messageIds) {
    const message = fetched.get(id);
    if (message) timeline.push({ id, internalDate: Number(message.internalDate ?? 0), participant: participantOf(message, alias) });
  }
  for (const reply of sentReplies) {
    timeline.push({ id: reply.id, internalDate: reply.internalDate, participant: { key: alias, name: SELF_NAME, isSelf: true } });
  }
  timeline.sort((left, right) => left.internalDate - right.internalDate || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

  const seen = new Map<string, Participant>();
  for (const { participant } of timeline) if (!seen.has(participant.key)) seen.set(participant.key, participant);
  const people = [...seen.values()];

  const latest = fetched.get(index.messageIds[0] ?? '');
  return {
    threadId: index.threadId,
    internalDate: index.internalDate,
    subject: latest ? headerValue(latest, 'Subject') : '',
    snippet: latest?.snippet ?? '',
    senders: people.slice(0, SENDER_LIMIT).map(({ name, isSelf }) => ({ name, isSelf })),
    moreSenders: Math.max(0, people.length - SENDER_LIMIT),
    messageCount: index.messageIds.length,
    unread: index.unread,
  };
}
