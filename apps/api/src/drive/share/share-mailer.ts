import { CRLF, encodeAddressHeader, encodeAddressList, encodeTextHeader, foldHeader, sanitizeHeaderValue } from '../../common/mime/encode-header';
import type { GmailMailClient } from '../../google/gmail-mail.client';
import type { GmailMailboxRef } from '../../google/gmail-mail.types';
import { normalizeAddress, sameAddress } from '../../mail-index/address';

export interface ShareMail {
  // Hộp thư hub (đường send-as của DSN-1/CMP-06).
  ref: GmailMailboxRef;
  alias: { address: string; displayName: string };
  to: string;
  fileId: string;
  fileName: string;
  role: string;
  note: string;
}

const ROLE_LABEL: Record<string, string> = { reader: 'Viewer', commenter: 'Commenter', writer: 'Editor' };

const wrapBase64 = (content: string): string => (Buffer.from(content, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join(CRLF);

// SPEC-9/R-13, DSN-3/RZ-13: From và Reply-To là alias; tiêu đề `<tên alias> shared "<tên>" with you`; thân có link, quyền, lời nhắn
// và dòng nói trả lời tới alias. Không có địa chỉ hub.
export function buildShareMail(mail: ShareMail): string {
  const text = [
    `${mail.alias.displayName} (${mail.alias.address}) shared "${mail.fileName}" with you.`,
    '',
    `Link: https://drive.google.com/open?id=${encodeURIComponent(mail.fileId)}`,
    `Access: ${ROLE_LABEL[mail.role] ?? mail.role}`,
    ...(mail.note.trim() === '' ? [] : ['', mail.note]),
    '',
    `Replies to this email go to ${mail.alias.address}.`,
  ].join('\n');
  const headers = [
    encodeAddressHeader('From', mail.alias.displayName, mail.alias.address),
    foldHeader('Reply-To', [sanitizeHeaderValue(mail.alias.address)]),
    encodeAddressList('To', [mail.to]),
    encodeTextHeader('Subject', `${mail.alias.displayName} shared "${mail.fileName}" with you`),
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  return `${headers.join(CRLF)}${CRLF}${CRLF}${wrapBase64(text)}${CRLF}`;
}

// DSN-3/CMP-07: gửi thư chia sẻ từ alias qua send-as của hub. Trả false khi không gửi được (không client, không send-as, Gmail lỗi).
export class ShareMailer {
  constructor(private client?: Pick<GmailMailClient, 'listSendAs' | 'sendMessage'>) {}

  async send(mail: ShareMail): Promise<boolean> {
    if (this.client === undefined) return false;
    try {
      // Không có send-as thì Gmail đổi From thành hub: không gửi (SPEC-9/R-13).
      const sendAs = await this.client.listSendAs(mail.ref);
      if (!sendAs.some((entry) => sameAddress(normalizeAddress(entry.sendAsEmail), normalizeAddress(mail.alias.address)))) return false;
      await this.client.sendMessage(mail.ref, buildShareMail(mail));
      return true;
    } catch {
      return false;
    }
  }
}
