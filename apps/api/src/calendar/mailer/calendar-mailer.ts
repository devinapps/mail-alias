import { randomBytes } from 'node:crypto';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { CRLF, encodeAddressHeader, encodeAddressList, encodeTextHeader, foldHeader, sanitizeHeaderValue } from '../../common/mime/encode-header';
import type { GmailMailClient } from '../../google/gmail-mail.client';
import type { GmailMailboxRef } from '../../google/gmail-mail.types';
import { normalizeAddress, sameAddress } from '../../mail-index/address';
import { buildCalendarMessage, type CalendarMessage, type CalendarMessageInput } from '../ical/ical-writer';
import { calendarRecipients } from './recipients';

export const SEND_AS_MISSING_MESSAGE = 'Alias chưa sẵn sàng gửi thư, liên hệ admin';

// SPEC-8/R-06, DSN-2/RZ-06: alias không có send-as trên hub; tầng HTTP trả 409 với thông báo này.
export class SendAsMissingError extends AppError {
  constructor() {
    super(ErrorCode.CONFLICT, 409, { message: SEND_AS_MISSING_MESSAGE });
  }
}

export interface CalendarMailInput {
  // Hộp thư hub (đường send-as của DSN-1/CMP-06).
  ref: GmailMailboxRef;
  alias: { address: string; displayName: string };
  calendarId: string;
  // Danh sách khách app tự giữ (DM-08).
  guests: string[];
  message: CalendarMessageInput;
}

const wrapBase64 = (content: string): string => (Buffer.from(content, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join(CRLF);

const part = (contentType: string, content: string): string => [`Content-Type: ${contentType}`, 'Content-Transfer-Encoding: base64', '', wrapBase64(content)].join(CRLF);

// SPEC-8/R-04: From và Reply-To là địa chỉ alias. SPEC-8/AC-15: thân multipart/mixed gồm multipart/alternative (text/plain + text/calendar)
// và tệp invite.ics (application/ics): Gmail API bỏ phần text/calendar trong alternative khi gửi, còn tệp đính kèm thì giữ, nên Gmail người
// nhận dựng nút Accept/Decline từ tệp; Outlook đọc phần text/calendar.
function buildRaw(from: CalendarMailInput['alias'], to: string, mail: CalendarMessage): string {
  const mixed = `=_${randomBytes(16).toString('hex')}`;
  const edge = `=_${randomBytes(16).toString('hex')}`;
  const headers = [
    encodeAddressHeader('From', from.displayName, from.address),
    foldHeader('Reply-To', [sanitizeHeaderValue(from.address)]),
    encodeAddressList('To', [to]),
    encodeTextHeader('Subject', mail.subject),
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ];
  const alternative = [
    `Content-Type: multipart/alternative; boundary="${edge}"`,
    '',
    [`--${edge}`, part('text/plain; charset=UTF-8', mail.text), `--${edge}`, part(mail.calendarContentType, mail.calendar), `--${edge}--`].join(CRLF),
  ].join(CRLF);
  const attachment = [
    'Content-Type: application/ics; name="invite.ics"',
    'Content-Disposition: attachment; filename="invite.ics"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(mail.calendar),
  ].join(CRLF);
  const body = [`--${mixed}`, alternative, `--${mixed}`, attachment, `--${mixed}--`].join(CRLF);
  return `${headers.join(CRLF)}${CRLF}${CRLF}${body}${CRLF}`;
}

// DSN-2/CMP-07: gửi thư lịch từ alias qua send-as của hub.
export class CalendarMailer {
  // SPEC-8/R-14: timeZone là múi giờ công ty, dùng cho giờ trong phần chữ của thư.
  constructor(
    private readonly client: Pick<GmailMailClient, 'listSendAs' | 'sendMessage'>,
    private readonly timeZone?: string,
  ) {}

  // SPEC-8/R-06: gọi trước mọi thao tác sẽ gửi thư (trước cả khi ghi Google).
  async assertCanSend(ref: GmailMailboxRef, alias: string): Promise<void> {
    const sendAs = await this.client.listSendAs(ref);
    if (!sendAs.some((entry) => sameAddress(normalizeAddress(entry.sendAsEmail), normalizeAddress(alias)))) throw new SendAsMissingError();
  }

  // Trả các địa chỉ đã gửi; không có khách nhận thư thì không gửi gì.
  async send(input: CalendarMailInput): Promise<string[]> {
    // SPEC-8/R-06: không send-as thì không thư nào đi.
    await this.assertCanSend(input.ref, input.alias.address);
    // SPEC-8/R-07: không bao giờ gửi tới alias, hub hay calendar_id.
    const forbidden = { alias: input.alias.address, hub: input.ref.mailbox, calendarId: input.calendarId };
    const recipients = calendarRecipients(input.guests, forbidden);
    if (recipients.length === 0) return [];
    const message = input.message;
    // SPEC-8/R-04: khách không thấy hộp thư hub, kể cả trong ATTENDEE.
    const attendees = calendarRecipients(
      message.event.attendees.map((a) => a.email),
      forbidden,
    );
    const mail = buildCalendarMessage({
      ...message,
      ...(this.timeZone === undefined ? {} : { timeZone: this.timeZone }),
      event: { ...message.event, attendees: message.event.attendees.filter((a) => attendees.includes(a.email.trim())) },
    });
    // SPEC-8/R-06: gửi từ alias tới từng khách.
    for (const to of recipients) await this.client.sendMessage(input.ref, buildRaw(input.alias, to, mail));
    return recipients;
  }
}
