import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { buildMimeMessage, composeSignedBody } from '../../src/mail/mime-builder';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';

// PLAN-4/TK-30, DSN-1/RZ-55, DSN-1/RZ-68, DSN-1/RZ-95: bộ dựng MIME, gửi bằng client thật tới Gmail giả.
const HUB = testAddress('hub-mail');
const ALIAS = testAddress('alias-a');
const OUTSIDE = testAddress('outside');
const HUB_REF = { flow: GOOGLE_FLOW.hub, mailbox: HUB } as const;

interface Header {
  name: string;
  value: string;
}

const splitMessage = (raw: string): { head: string; body: string } => {
  const at = raw.indexOf('\r\n\r\n');
  return { head: raw.slice(0, at), body: raw.slice(at + 4) };
};

// Gỡ gấp dòng: dòng bắt đầu bằng khoảng trắng nối vào header trước.
const parseHeaders = (head: string): Header[] => {
  const headers: Header[] = [];
  for (const line of head.split('\r\n')) {
    if (/^[ \t]/.test(line)) headers[headers.length - 1]!.value += line;
    else headers.push({ name: line.slice(0, line.indexOf(':')), value: line.slice(line.indexOf(':') + 1).trim() });
  }
  return headers;
};

const header = (headers: Header[], name: string): string | undefined =>
  headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

// RFC 2047: các encoded-word liền nhau (cách nhau khoảng trắng) nối lại.
const decodeWords = (value: string): string =>
  value
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_m, data: string) => Buffer.from(data, 'base64').toString('utf8'));

const parts = (body: string, boundary: string): string[] =>
  body
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => part.replace(/^\r\n/, '').replace(/\r\n$/, ''));

const boundaryOf = (contentType: string): string => /boundary="?([^";\s]+)"?/.exec(contentType)![1]!;

// RFC 2231: filename*0*=UTF-8''..., filename*1*=... hoặc filename="..." thường.
const filenameOf = (disposition: string): string => {
  const plain = /filename="((?:[^"\\]|\\.)*)"/.exec(disposition);
  if (plain) return plain[1]!.replace(/\\(.)/g, '$1');
  const chunks = [...disposition.matchAll(/filename\*(\d+)\*=([^;]*)/g)].sort((a, b) => Number(a[1]) - Number(b[1]));
  const encoded = chunks.map((c) => c[2]!.trim()).join('').replace(/^UTF-8''/, '');
  return decodeURIComponent(encoded);
};

const decodeText = (entity: string): string => {
  const { head, body } = splitMessage(entity);
  expect(header(parseHeaders(head), 'content-transfer-encoding')).toMatch(/^(base64|quoted-printable)$/i);
  return Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8');
};

describe('bộ dựng MIME (PLAN-4/TK-30)', () => {
  const fake = new FakeGmail();
  let client: GmailMailClient;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.addMailbox(HUB);
    client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
  });

  const sendAndRead = async (raw: string): Promise<string> => {
    await client.sendMessage(HUB_REF, raw);
    return fake.mailbox(HUB).sent[0]!.raw;
  };

  it('SPEC-3/AC-22 "Nguyễn Văn Á" tới nguyên vẹn, From và Reply-To là alias, địa chỉ hub không có trong From hay Reply-To', async () => {
    const raw = buildMimeMessage({
      from: { displayName: 'Nguyễn Văn Á', address: ALIAS },
      to: [OUTSIDE],
      subject: 'Chào bạn',
      text: 'Nội dung tiếng Việt',
    });
    const received = await sendAndRead(raw);
    const { head, body } = splitMessage(received);
    const headers = parseHeaders(head);
    const from = header(headers, 'from')!;
    expect(decodeWords(from)).toBe(`Nguyễn Văn Á <${ALIAS}>`);
    expect(from).not.toContain('Nguyễn');
    expect(header(headers, 'reply-to')).toBe(ALIAS);
    expect(head).not.toContain(HUB);
    expect(decodeWords(header(headers, 'subject')!)).toBe('Chào bạn');
    expect(header(headers, 'to')).toBe(OUTSIDE);
    expect(decodeText(`${head}\r\n\r\n${body}`)).toBe('Nội dung tiếng Việt');
  });

  it('SPEC-3/AC-22 tên hiển thị ASCII có dấu đặc biệt vẫn là một phrase hợp lệ', () => {
    const raw = buildMimeMessage({ from: { displayName: 'Doe, "J"', address: ALIAS }, to: [OUTSIDE], subject: 's', text: 't' });
    const from = header(parseHeaders(splitMessage(raw).head), 'from')!;
    expect(from).toBe(`"Doe, \\"J\\"" <${ALIAS}>`);
  });

  it('SPEC-3/AC-52 "../../x/passwd" thành "passwd", tên tiếng Việt 200 ký tự và 50 người nhận tới nguyên vẹn, không dòng header quá 998 ký tự', async () => {
    const vietnamese = 'Tệp_đính_kèm_tiếng_Việt_ắ'.repeat(8).slice(0, 200);
    expect([...vietnamese]).toHaveLength(200);
    const recipients = Array.from({ length: 50 }, (_, index) => testAddress(`recipient-with-a-long-local-part-${index}`));
    const raw = buildMimeMessage({
      from: { displayName: 'Nguyễn Văn Á', address: ALIAS },
      to: recipients,
      subject: 'Tệp đính kèm '.repeat(40),
      text: 'xin chào',
      attachments: [
        { filename: '../../x/passwd', content: Buffer.from('root') },
        { filename: `${vietnamese}.pdf`, content: Buffer.from([0, 1, 2, 3, 255]) },
      ],
    });
    const received = await sendAndRead(raw);
    const { head, body } = splitMessage(received);
    for (const line of received.split('\r\n')) expect(line.length).toBeLessThanOrEqual(998);
    for (const line of head.split('\r\n')) expect(line.length).toBeLessThanOrEqual(998);

    const headers = parseHeaders(head);
    expect(header(headers, 'to')!.split(/,\s*/)).toEqual(recipients);
    expect(decodeWords(header(headers, 'subject')!)).toBe('Tệp đính kèm '.repeat(40));

    const mixed = parts(body, boundaryOf(header(headers, 'content-type')!));
    expect(mixed).toHaveLength(3);
    const first = splitMessage(mixed[1]!);
    const firstHeaders = parseHeaders(first.head);
    expect(filenameOf(header(firstHeaders, 'content-disposition')!)).toBe('passwd');
    expect(header(firstHeaders, 'content-type')).toMatch(/^application\/octet-stream/);
    expect(Buffer.from(first.body.replace(/\s/g, ''), 'base64').toString()).toBe('root');
    const second = splitMessage(mixed[2]!);
    const secondHeaders = parseHeaders(second.head);
    expect(filenameOf(header(secondHeaders, 'content-disposition')!)).toBe(`${vietnamese}.pdf`);
    expect(header(secondHeaders, 'content-type')).toMatch(/^application\/pdf/);
    expect([...Buffer.from(second.body.replace(/\s/g, ''), 'base64')]).toEqual([0, 1, 2, 3, 255]);
  });

  it('SPEC-3/AC-52 tên tệp bỏ ký tự điều khiển và đường dẫn, rỗng thì dùng tên mặc định, kiểu tệp ngoài bảng thì application/octet-stream', () => {
    const raw = buildMimeMessage({
      from: { displayName: 'A', address: ALIAS },
      to: [OUTSIDE],
      subject: 's',
      text: 't',
      attachments: [
        { filename: 'a\r\nb.pdf', content: Buffer.from('1') },
        { filename: 'C:\\dir\\r\u2028e.PNG', content: Buffer.from('2') },
        { filename: '..', content: Buffer.from('3') },
        { filename: 'x.exe', content: Buffer.from('4') },
      ],
    });
    const { head, body } = splitMessage(raw);
    const entities = parts(body, boundaryOf(header(parseHeaders(head), 'content-type')!)).slice(1);
    const info = entities.map((entity) => {
      const headers = parseHeaders(splitMessage(entity).head);
      return [filenameOf(header(headers, 'content-disposition')!), header(headers, 'content-type')!.split(';')[0]];
    });
    expect(info).toEqual([
      ['ab.pdf', 'application/pdf'],
      ['re.PNG', 'image/png'],
      ['attachment', 'application/octet-stream'],
      ['x.exe', 'application/octet-stream'],
    ]);
  });

  it('SPEC-3/AC-52 thư không đính kèm là text/plain UTF-8 transfer-encode; có html thì multipart/alternative; Cc, Bcc, In-Reply-To, References đi đúng header', () => {
    const plain = buildMimeMessage({ from: { displayName: 'A', address: ALIAS }, to: [OUTSIDE], subject: '', text: '' });
    const plainHeaders = parseHeaders(splitMessage(plain).head);
    expect(header(plainHeaders, 'content-type')).toMatch(/^text\/plain; charset="?UTF-8"?$/i);
    expect(header(plainHeaders, 'mime-version')).toBe('1.0');

    const refs = Array.from({ length: 40 }, (_, index) => `<ref-${index}-${'x'.repeat(30)}@mail.example.invalid>`);
    const rich = buildMimeMessage({
      from: { displayName: 'A', address: ALIAS },
      to: [OUTSIDE],
      cc: [testAddress('cc')],
      bcc: [testAddress('bcc')],
      subject: 's',
      text: 'plain',
      html: '<p>rich ✓</p>',
      inReplyTo: refs[39]!,
      references: refs,
    });
    const { head, body } = splitMessage(rich);
    const headers = parseHeaders(head);
    expect(header(headers, 'cc')).toBe(testAddress('cc'));
    expect(header(headers, 'bcc')).toBe(testAddress('bcc'));
    expect(header(headers, 'in-reply-to')).toBe(refs[39]);
    expect(header(headers, 'references')!.split(/\s+/)).toEqual(refs);
    for (const line of head.split('\r\n')) expect(line.length).toBeLessThanOrEqual(998);
    const alternative = parts(body, boundaryOf(header(headers, 'content-type')!));
    expect(header(headers, 'content-type')).toMatch(/^multipart\/alternative/);
    expect(decodeText(alternative[0]!)).toBe('plain');
    expect(decodeText(alternative[1]!)).toBe('<p>rich ✓</p>');
  });
});

// PLAN-4/TK-71, DSN-1/RZ-103, RZ-104: chữ ký trong thư gửi đi.
describe('MIME có chữ ký (PLAN-4/TK-71)', () => {
  const SHA = 'a'.repeat(64);
  const LOGO_SRC = `/api/mail/signature/logo/${SHA}`;
  const base = { from: { displayName: 'A', address: ALIAS }, to: [OUTSIDE], subject: 's' };

  it('SPEC-3/AC-161 chữ ký dạng chữ: link thành "chữ (URL)", logo thành alt, thân rồi chữ ký rồi phần trích', () => {
    const html = `<p><a href="https://inapps.net" target="_blank" rel="noopener noreferrer">InApps</a></p><p><img src="${LOGO_SRC}" alt="InApps logo"></p>`;
    const { text } = composeSignedBody('Chao', 'Thu goc', html, SHA);
    expect(text).toContain('InApps (https://inapps.net)');
    expect(text).toContain('InApps logo');
    expect(text).not.toContain('<');
    expect(text.indexOf('Chao')).toBeLessThan(text.indexOf('InApps (https://inapps.net)'));
    expect(text.indexOf('InApps logo')).toBeLessThan(text.indexOf('Thu goc'));
  });

  it('SPEC-3/AC-156 phần HTML: thân và phần trích escape nguyên văn, mỗi dòng một <br>, chữ ký ở giữa; src logo thành cid:', () => {
    const { html } = composeSignedBody('<b>Giá</b>\nhai', 'Thư gốc <b>x</b>', `<p>Ký <img src="${LOGO_SRC}" alt="l"></p>`, SHA);
    expect(html).toContain('&lt;b&gt;Giá&lt;/b&gt;<br>hai');
    expect(html).toContain('Thư gốc &lt;b&gt;x&lt;/b&gt;');
    expect(html.indexOf('hai')).toBeLessThan(html.indexOf('Ký'));
    expect(html.indexOf('Ký')).toBeLessThan(html.indexOf('Thư gốc'));
    expect(html).toContain(`src="cid:logo-${SHA}@mail-alias"`);
    expect(html).not.toContain('/api/mail/signature/logo');
  });

  it('SPEC-3/AC-155 có logo: multipart/alternative{text/plain, multipart/related{text/html, ảnh inline Content-ID}}; không logo thì không lớp related', () => {
    const logo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const raw = buildMimeMessage({ ...base, text: 't', html: `<img src="cid:logo-${SHA}@mail-alias">`, inline: { contentId: `logo-${SHA}@mail-alias`, contentType: 'image/png', content: logo } });
    const { head, body } = splitMessage(raw);
    const top = header(parseHeaders(head), 'content-type')!;
    expect(top).toMatch(/^multipart\/alternative/);
    const [plain, related] = parts(body, boundaryOf(top)) as [string, string];
    expect(splitMessage(plain).head).toMatch(/text\/plain/);
    const relatedHeaders = parseHeaders(splitMessage(related).head);
    expect(header(relatedHeaders, 'content-type')).toMatch(/^multipart\/related/);
    const [htmlPart, image] = parts(splitMessage(related).body, boundaryOf(header(relatedHeaders, 'content-type')!)) as [string, string];
    expect(splitMessage(htmlPart).head).toMatch(/text\/html/);
    const imageHeaders = parseHeaders(splitMessage(image).head);
    expect(header(imageHeaders, 'content-type')).toBe('image/png');
    expect(header(imageHeaders, 'content-id')).toBe(`<logo-${SHA}@mail-alias>`);
    expect(header(imageHeaders, 'content-disposition')).toBe('inline');
    expect(Buffer.from(splitMessage(image).body.replace(/\s/g, ''), 'base64')).toEqual(logo);

    const noLogo = buildMimeMessage({ ...base, text: 't', html: '<p>x</p>' });
    expect(noLogo).not.toContain('multipart/related');
  });
});
