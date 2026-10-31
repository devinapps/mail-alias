import { describe, expect, it } from 'vitest';
import type { GmailMessage, GmailPayload } from '../../src/google/gmail-mail.types';
import { selectContent } from '../../src/mail/message-content';

// PLAN-4/TK-14, DSN-1/RZ-65: bảng quyết định nội dung thư SPEC-3/R-21 trên cấu trúc thư Gmail format=full.

const SNIPPET = 'Snippet cua Google';

const encode = (text: string | Buffer): string => Buffer.from(text).toString('base64url');
const plain = (text: string, extra: Partial<GmailPayload> = {}): GmailPayload => ({ mimeType: 'text/plain', body: { size: text.length, data: encode(text) }, ...extra });
const html = (text: string, extra: Partial<GmailPayload> = {}): GmailPayload => ({ mimeType: 'text/html', body: { size: text.length, data: encode(text) }, ...extra });
const attachment = (filename: string, mimeType: string, text: string): GmailPayload => ({
  partId: filename,
  mimeType,
  filename,
  body: { attachmentId: `att-${filename}`, size: text.length },
});
// Part văn bản không có tên tệp nhưng có attachmentId (Gmail tách phần lớn ra khỏi thân thư).
const detached = (mimeType: string): GmailPayload => ({ mimeType, body: { attachmentId: 'att-detached', size: 99_999 } });
const multipart = (mimeType: string, ...parts: GmailPayload[]): GmailPayload => ({ mimeType, parts });
const message = (payload: GmailPayload | undefined, snippet: string | null = SNIPPET): GmailMessage => ({
  id: 'm1',
  threadId: 't1',
  ...(snippet === null ? {} : { snippet }),
  payload,
});

describe('chọn nội dung thư theo bảng quyết định R-21 (PLAN-4/TK-14)', () => {
  const VI = 'Xin chào anh Nguyễn Thị Ánh,\nĐây là thư tiếng Việt: ướt át, cường điệu, ơn Đức.\nTrân trọng';

  it('SPEC-3/AC-47 thư có đính kèm, văn bản thuần và HTML lồng nhau bằng tiếng Việt hiện văn bản thuần không lỗi dấu', () => {
    const payload = multipart(
      'multipart/mixed',
      multipart('multipart/alternative', plain(VI), multipart('multipart/related', html('<p>Ban HTML khong duoc dung</p>'))),
      attachment('ghi-chu.txt', 'text/plain', 'NOI DUNG TEP DINH KEM'),
    );
    expect(selectContent(message(payload))).toEqual({ contentType: 'text', content: VI });
  });

  it('SPEC-3/AC-47 thư chỉ có HTML hiện văn bản có định dạng, không có mã HTML thô', () => {
    const raw = '<html><head><title>Tieu de</title><style>p{color:red}</style></head><body><p class="a">Xin <b>chào</b></p><script>alert(1)</script></body></html>';
    const result = selectContent(message(multipart('multipart/mixed', multipart('multipart/alternative', html(raw)))));
    expect(result).toEqual({ contentType: 'html', content: '<p>Xin <b>chào</b></p>' });
    expect(result.content).not.toMatch(/<html|<head|<body|<style|<script|class=|alert/i);
  });

  it('SPEC-3/AC-47 thư chỉ có đính kèm hiện snippet, không hiện nội dung tệp', () => {
    const payload = multipart(
      'multipart/mixed',
      attachment('bi-mat.txt', 'text/plain', 'NOI DUNG TEP DINH KEM'),
      attachment('trang.html', 'text/html', '<p>HTML TEP DINH KEM</p>'),
      detached('text/plain'),
      detached('text/html'),
    );
    expect(selectContent(message(payload))).toEqual({ contentType: 'text', content: SNIPPET });
  });

  it('SPEC-3/AC-47 part văn bản có tên tệp hay attachmentId là đính kèm kể cả khi có nội dung nhúng sẵn', () => {
    const payload = multipart('multipart/mixed', plain('NOI DUNG TEP', { filename: 'a.txt' }), html('<p>HTML TEP</p>', { body: { attachmentId: 'x', data: encode('<p>HTML TEP</p>') } }));
    expect(selectContent(message(payload))).toEqual({ contentType: 'text', content: SNIPPET });
  });

  it('SPEC-3/AC-111 thư có phần văn bản thuần rỗng và phần HTML hiện bản HTML đã làm sạch', () => {
    const empty = multipart('multipart/alternative', plain(''), html('<p onclick="alert(1)">Ban <i>HTML</i></p>'));
    expect(selectContent(message(empty))).toEqual({ contentType: 'html', content: '<p>Ban <i>HTML</i></p>' });
    // Gmail không gửi `data` khi thân rỗng.
    const noData = multipart('multipart/alternative', { mimeType: 'text/plain', body: { size: 0 } }, html('<p>Ban HTML</p>'));
    expect(selectContent(message(noData))).toEqual({ contentType: 'html', content: '<p>Ban HTML</p>' });
  });

  it('SPEC-3/AC-111 thư có phần văn bản thuần chỉ gồm dấu cách, tab và xuống dòng cùng phần HTML hiện bản HTML đã làm sạch', () => {
    const blank = multipart('multipart/alternative', plain('  \t\r\n \n\t  '), html('<p>Ban HTML</p><script>alert(1)</script>'));
    expect(selectContent(message(blank))).toEqual({ contentType: 'html', content: '<p>Ban HTML</p>' });
  });

  it('SPEC-3/R-21 phần chỉ có ký tự trắng và không có HTML thì rơi xuống snippet', () => {
    expect(selectContent(message(plain(' \t\n')))).toEqual({ contentType: 'text', content: SNIPPET });
  });

  it('SPEC-3/R-21 văn bản thuần ở bất kỳ đâu trong cấu trúc thắng HTML đứng trước nó', () => {
    const payload = multipart('multipart/mixed', html('<p>HTML dung truoc</p>'), multipart('multipart/alternative', multipart('multipart/related', plain('van ban sau'))));
    expect(selectContent(message(payload))).toEqual({ contentType: 'text', content: 'van ban sau' });
  });

  it('SPEC-3/R-21 văn bản thuần được giữ nguyên từng ký tự, kể cả mã trông như HTML (trình duyệt hiện dạng text)', () => {
    const text = '  <script>alert(1)</script> &amp; <b>x</b>\n';
    expect(selectContent(message(plain(text)))).toEqual({ contentType: 'text', content: text });
  });

  it('SPEC-3/R-21 HTML bị làm sạch hết chữ (chỉ ảnh, script) thì rơi xuống snippet, không trả HTML rỗng hay thô', () => {
    const result = selectContent(message(html('<img src="https://tracker.test/p.gif"><script>alert(1)</script>')));
    expect(result).toEqual({ contentType: 'text', content: SNIPPET });
  });

  it('SPEC-3/R-21 HTML đầu tiên rỗng sau khi làm sạch thì thử HTML kế tiếp', () => {
    const payload = multipart('multipart/mixed', html('<img src="x">'), html('<p>HTML thu hai</p>'));
    expect(selectContent(message(payload))).toEqual({ contentType: 'html', content: '<p>HTML thu hai</p>' });
  });

  it('SPEC-3/R-21 không có part nào và không có snippet thì nội dung rỗng', () => {
    expect(selectContent(message(undefined, null))).toEqual({ contentType: 'text', content: '' });
    expect(selectContent(message(multipart('multipart/mixed'), null))).toEqual({ contentType: 'text', content: '' });
  });

  it('SPEC-3/AC-47 giải mã theo charset khai báo của part: ISO-8859-1 và UTF-8 không lỗi dấu', () => {
    const latin = plain('', { body: { data: encode(Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x63, 0x72, 0xe8, 0x6d, 0x65])) }, headers: [{ name: 'Content-Type', value: 'text/plain; charset="ISO-8859-1"' }] });
    expect(selectContent(message(latin)).content).toBe('Café crème');
    const utf8 = plain(VI, { headers: [{ name: 'content-type', value: 'text/plain; charset=utf-8' }] });
    expect(selectContent(message(utf8)).content).toBe(VI);
    const unknown = plain(VI, { headers: [{ name: 'Content-Type', value: 'text/plain; charset=khong-co-that' }] });
    expect(selectContent(message(unknown)).content).toBe(VI);
  });
});
