import { describe, expect, it } from 'vitest';
import { AppError, ErrorCode } from '../../src/common/errors/error-codes';
import { buildMimeMessage } from '../../src/mail/mime-builder';
import { validateOutgoingHeaders, type OutgoingHeaders } from '../../src/mail/header-validator';
import { testAddress } from '../support/accounts';

// PLAN-4/TK-31, SPEC-3/R-24, SPEC-3/T-08, DSN-1/RZ-68: ký tự điều khiển bị từ chối, lỗi thì không gửi gì.
const ALIAS = testAddress('alias-a');
const OUTSIDE = testAddress('outside');

// Cổng gửi giả: chỉ buildMimeMessage chạy sau khi validator qua; ghi lại thư đã "rời hub".
function trySend(sent: string[], draft: Partial<OutgoingHeaders>): void {
  const headers: OutgoingHeaders = { to: [OUTSIDE], subject: 'Hello', ...draft };
  const { attachmentNames } = validateOutgoingHeaders(headers);
  sent.push(
    buildMimeMessage({
      from: { displayName: 'A', address: ALIAS },
      to: headers.to,
      subject: headers.subject,
      inReplyTo: headers.inReplyTo,
      references: headers.references,
      attachments: attachmentNames.map((filename) => ({ filename, content: new Uint8Array([1]) })),
    }),
  );
}

const rejectedField = (fn: () => void): string | undefined => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(ErrorCode.BAD_REQUEST);
    expect((error as AppError).getStatus()).toBe(400);
    return ((error as AppError).details as { field: string }).field;
  }
  return undefined;
};

describe('header validator', () => {
  it('SPEC-3/AC-51 tiêu đề có CR LF bị từ chối và không gì được gửi, tiêu đề có tab được gửi', () => {
    const sent: string[] = [];
    expect(rejectedField(() => trySend(sent, { subject: `Hi\r\nBcc: ${testAddress('evil')}` }))).toBe('subject');
    expect(sent).toHaveLength(0);
    trySend(sent, { subject: 'Hi\tthere' });
    expect(sent).toHaveLength(1);
  });

  it('SPEC-3/AC-79 người nhận có CR LF, tham chiếu có LF, tiêu đề có U+0085 bị từ chối; tên tệp a CR LF b.pdf gửi trên một dòng', () => {
    const sent: string[] = [];
    expect(rejectedField(() => trySend(sent, { to: [`${testAddress('a')}\r\nBcc: ${testAddress('e')}`] }))).toBe('to');
    expect(rejectedField(() => trySend(sent, { references: ['<r@x>\n<s@x>'] }))).toBe('references');
    expect(rejectedField(() => trySend(sent, { subject: 'Hi\u0085there' }))).toBe('subject');
    expect(sent).toHaveLength(0);
    trySend(sent, { attachmentNames: ['a\r\nb.pdf'] });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('filename="ab.pdf"');
  });

  it('SPEC-3/AC-79 mọi ký tự trong T-08 bị từ chối ở cc, bcc, inReplyTo; tab được phép', () => {
    for (const code of [0x00, 0x1f, 0x7f, 0x9f, 0x2028, 0x2029]) {
      const ch = String.fromCharCode(code);
      expect(rejectedField(() => validateOutgoingHeaders({ to: [OUTSIDE], cc: [`x${ch}`], subject: '' }))).toBe('cc');
      expect(rejectedField(() => validateOutgoingHeaders({ to: [OUTSIDE], bcc: [`x${ch}`], subject: '' }))).toBe('bcc');
      expect(rejectedField(() => validateOutgoingHeaders({ to: [OUTSIDE], subject: '', inReplyTo: `x${ch}` }))).toBe('inReplyTo');
    }
    expect(rejectedField(() => validateOutgoingHeaders({ to: [`a\t${OUTSIDE}`], subject: '' }))).toBeUndefined();
  });
});
