import type { GmailMailboxRef, GmailMailClient, GmailMessage } from '../../google/gmail-mail.client';

// Ký tự phá cú pháp truy vấn Gmail khi đặt trong nháy kép: alias mang chúng là alias không rõ (SPEC-8/R-09).
const UNSAFE_ALIAS = /[\s"(){}<>\\\u0000-\u001f\u007f]/;

export class InvitationSearchRefusedError extends Error {
  constructor() {
    super('Địa chỉ alias rỗng hoặc không rõ');
    this.name = 'InvitationSearchRefusedError';
  }
}

export interface FoundInvitation {
  message: GmailMessage;
  fromSpam: boolean;
}

// SPEC-8/R-09: alias rỗng, chỉ ký tự trắng hoặc không đặt được vào truy vấn thì từ chối trước mọi lời gọi Gmail.
function normalizedAlias(alias: string): string {
  const value = alias.trim().toLowerCase();
  if (value === '' || UNSAFE_ALIAS.test(value)) throw new InvitationSearchRefusedError();
  return value;
}

// DSN-2/RZ-09: chỉ Inbox và Spam, thư tới alias ở To hoặc Cc, có tệp lịch.
export const invitationQuery = (alias: string): string => `{in:inbox in:spam} {to:"${alias}" cc:"${alias}"} {filename:ics has:attachment}`;

// Địa chỉ trong một header danh sách địa chỉ: phần trong <...> nếu có, ngược lại cả mục.
function addresses(value: string): string[] {
  return value
    .split(',')
    .map((item) => (/<([^>]*)>/.exec(item)?.[1] ?? item).trim().toLowerCase())
    .filter((item) => item !== '');
}

// SPEC-8/R-09: Gmail khớp to:/cc: lỏng; lọc lại theo header To hoặc Cc khớp đúng alias (không dùng Delivered-To).
function addressedTo(message: GmailMessage, alias: string): boolean {
  return (message.payload?.headers ?? [])
    .filter((header) => ['to', 'cc'].includes(header.name.toLowerCase()))
    .some((header) => addresses(header.value).includes(alias));
}

// SPEC-8/R-09: thư lời mời của alias trong Inbox và Spam của hub, đã đọc đầy đủ; thư ở Spam được đánh dấu.
export async function searchInvitations(gmail: GmailMailClient, ref: GmailMailboxRef, alias: string): Promise<FoundInvitation[]> {
  const address = normalizedAlias(alias);
  const found: FoundInvitation[] = [];
  let pageToken: string | undefined;
  do {
    const page = await gmail.listMessages(ref, { q: invitationQuery(address), includeSpamTrash: true, ...(pageToken === undefined ? {} : { pageToken }) });
    for (const { id } of page.messages) {
      const message = await gmail.getMessageFull(ref, id);
      const labels = message.labelIds ?? [];
      if (!labels.includes('INBOX') && !labels.includes('SPAM')) continue;
      if (addressedTo(message, address)) found.push({ message, fromSpam: labels.includes('SPAM') });
    }
    pageToken = page.nextPageToken;
  } while (pageToken !== undefined);
  return found;
}
