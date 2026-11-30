import { describe, expect, it, vi } from 'vitest';
import type { GmailMessage, GmailPayload } from '../../src/google/gmail-mail.types';
import { ThreadDetailService } from '../../src/mail/thread-detail.service';

// PLAN-4/TK-72, DSN-1/RZ-105, SPEC-3/R-37: ảnh inline của chính thư (phần có Content-ID, img cid: trỏ tới) hiện tại chỗ, loại khỏi danh sách đính kèm.
// Thư dựng trực tiếp dạng cấu trúc Gmail format=full (multipart/related có phần ảnh inline), dịch vụ chạy với client Gmail giả lập tại chỗ.

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-body')]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpeg-body')]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.from('gif-body')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const BIG_PNG = Buffer.concat([PNG, Buffer.alloc(1_048_576)]);
const MAX_PNG = Buffer.concat([PNG, Buffer.alloc(1_048_576 - PNG.length)]);

const encode = (value: string | Buffer): string => Buffer.from(value).toString('base64url');
const dataUrl = (mime: string, bytes: Buffer): string => `data:${mime};base64,${bytes.toString('base64')}`;

interface InlinePart {
  cid: string;
  mimeType: string;
  bytes: Buffer;
  // Có attachmentId (Gmail tách phần ảnh, tải riêng) hay nhúng sẵn data.
  detached?: boolean;
  filename?: string;
}

const inlinePart = (part: InlinePart, index: number): GmailPayload => ({
  partId: `1.${index}`,
  mimeType: part.mimeType,
  filename: part.filename ?? `${part.cid}.img`,
  headers: [
    { name: 'Content-Type', value: `${part.mimeType}; name="${part.cid}.img"` },
    { name: 'Content-Disposition', value: 'inline' },
    { name: 'Content-ID', value: `<${part.cid}>` },
  ],
  body: part.detached === false ? { size: part.bytes.length, data: encode(part.bytes) } : { size: part.bytes.length, attachmentId: `att-${part.cid}` },
});

function build(html: string, parts: InlinePart[], extra: GmailPayload[] = []) {
  const message: GmailMessage = {
    id: 'm1',
    threadId: 't1',
    snippet: 'snippet',
    payload: {
      partId: '',
      mimeType: 'multipart/mixed',
      headers: [{ name: 'Subject', value: 'Thu co logo' }],
      parts: [
        {
          partId: '0',
          mimeType: 'multipart/alternative',
          parts: [{ partId: '0.0', mimeType: 'text/plain', body: { size: 3, data: encode('Lan') } }, { partId: '0.1', mimeType: 'text/html', body: { size: html.length, data: encode(html) } }],
        },
        { partId: '1', mimeType: 'multipart/related', parts: parts.map(inlinePart) },
        ...extra,
      ],
    },
  };
  const byAttachment = new Map(parts.map((part) => [`att-${part.cid}`, part.bytes]));
  const client = {
    getMessageFull: vi.fn(async () => message),
    batchGetMetadata: vi.fn(async () => []),
    getAttachment: vi.fn(async (_ref: unknown, _id: string, attachmentId: string) => byAttachment.get(attachmentId)!),
  };
  const accounts = { findById: vi.fn(async () => ({ address: 'b@example.invalid' })) };
  const pool = { query: vi.fn(async () => ({ rows: [{ id: 'm1', internal_date: '1', sent_by_alias: false, hub: 'hub@example.invalid' }] })) };
  const service = new ThreadDetailService(accounts as never, pool as never, { company: { timezone: 'Asia/Ho_Chi_Minh' } }, client as never);
  return { service, client };
}

const session = { accountId: 'b' } as never;
const open = async (service: ThreadDetailService) => {
  const [message] = (await service.thread(session, 't1', 'inbox')).messages;
  return message!;
};

describe('ảnh inline trong thư (PLAN-4/TK-72, RZ-105)', () => {
  it('SPEC-3/AC-155 B mở thư có logo inline và chữ đỏ #ff0000: logo hiện tại chỗ dạng data URL, chữ đỏ được giữ, danh sách đính kèm không có logo', async () => {
    const html = '<p><span style="color:#ff0000">Lan</span></p><img src="cid:logo1" alt="InApps logo">';
    const { service } = build(html, [{ cid: 'logo1', mimeType: 'image/png', bytes: PNG }]);

    const message = await open(service);
    expect(message.contentType).toBe('html');
    expect(message.content).toContain('<span style="color:#ff0000">Lan</span>');
    expect(message.content).toContain(`<img src="${dataUrl('image/png', PNG)}" alt="InApps logo" />`);
    expect(message.content).not.toContain('cid:');
    expect(message.attachments).toEqual([]);
  });

  it('SPEC-3/AC-155 cùng kết quả ở GET body của thư thu gọn; phần ảnh nhúng sẵn data (không attachmentId) cũng hiện và không vào danh sách đính kèm', async () => {
    const { service, client } = build('<img src="cid:logo1" alt="L">', [{ cid: 'logo1', mimeType: 'image/png', bytes: PNG, detached: false, filename: '' }]);

    const body = await service.body(session, 'm1');
    expect(body.content).toContain(dataUrl('image/png', PNG));
    expect(body.attachments).toEqual([]);
    expect(client.getAttachment).not.toHaveBeenCalled();
  });

  it('SPEC-3/AC-155 kiểu lấy theo magic bytes, không theo kiểu khai báo: JPEG khai là image/png vẫn là image/jpeg; GIF được nhận', async () => {
    const { service } = build('<img src="cid:a" alt="a"><img src="cid:b" alt="b">', [
      { cid: 'a', mimeType: 'image/png', bytes: JPEG },
      { cid: 'b', mimeType: 'image/gif', bytes: GIF },
    ]);
    const message = await open(service);
    expect(message.content).toContain(dataUrl('image/jpeg', JPEG));
    expect(message.content).toContain(dataUrl('image/gif', GIF));
    expect(message.attachments).toEqual([]);
  });

  it('SPEC-3/AC-155 phần SVG khai là PNG, phần quá 1 MB hay không được thẻ nào trỏ tới vẫn ở danh sách đính kèm; thẻ img trỏ tới nó và tới Content-ID không tồn tại hiện alt', async () => {
    const { service } = build('<p>x</p><img src="cid:svg" alt="Logo svg"><img src="cid:big" alt="Logo lon"><img src="cid:none" alt="Khong co">', [
      { cid: 'svg', mimeType: 'image/png', bytes: SVG },
      { cid: 'big', mimeType: 'image/png', bytes: BIG_PNG },
      { cid: 'free', mimeType: 'image/png', bytes: PNG },
    ]);
    const message = await open(service);
    expect(message.content).toBe('<p>x</p>Logo svgLogo lonKhong co');
    expect(message.attachments!.map((attachment) => attachment.id)).toEqual(['1.0', '1.1', '1.2']);
  });

  it('SPEC-3/AC-155 đúng 1 MB (1 048 576 byte) được nhận', async () => {
    const { service } = build('<img src="cid:max" alt="m">', [{ cid: 'max', mimeType: 'image/png', bytes: MAX_PNG }]);
    const message = await open(service);
    expect(message.content).toContain(dataUrl('image/png', MAX_PNG));
    expect(message.attachments).toEqual([]);
  });

  it('SPEC-3/R-37 ảnh từ xa và ảnh data: có sẵn trong HTML vẫn bị gỡ; chỉ ảnh cid của chính thư được hiện; đính kèm thường vẫn liệt kê', async () => {
    const html = `<img src="https://tracker.test/p.gif" alt="Tu xa"><img src="${dataUrl('image/jpeg', JPEG)}" alt="Tu data"><img src="cid:ok" alt="ok">`;
    const pdf: GmailPayload = { partId: '2', mimeType: 'application/pdf', filename: 'a.pdf', body: { size: 5, attachmentId: 'att-pdf' } };
    const { service } = build(html, [{ cid: 'ok', mimeType: 'image/png', bytes: PNG }], [pdf]);
    const message = await open(service);
    expect(message.content).toBe(`Tu xa<img src="${dataUrl('image/png', PNG)}" alt="ok" />`);
    expect(message.attachments).toEqual([{ id: '2', name: 'a.pdf', size: 5, mimeType: 'application/pdf' }]);
  });

  it('SPEC-3/R-37 chỉ màu #rrggbb được giữ: màu tên, rgb() và thuộc tính style khác bị bỏ', async () => {
    const { service } = build('<span style="color:#00FF00;position:fixed">a</span><span style="color:red">b</span><span style="color:rgb(1,2,3)">c</span>', []);
    const message = await open(service);
    expect(message.content).toBe('<span style="color:#00FF00">a</span>bc');
  });
});
