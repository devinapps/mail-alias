import { describe, expect, it } from 'vitest';
import { contentDisposition, contentTypeOf, sanitizeFilename } from '../../src/common/mime/encode-filename';
import { encodeAddressHeader, encodeTextHeader, sanitizeHeaderValue } from '../../src/common/mime/encode-header';
import { decodeEncodedWords, decodeFilename, parseHeaderBlock } from '../../src/common/mime/decode';
import { buildMimeMessage } from '../../src/mail/mime-builder';

// PLAN-5/TK-31, SPEC-4/R-08, DSN-1/RZ-95: mã hóa MIME dùng chung, đọc lại bằng bộ phân tích tách header độc lập với bộ mã hóa.
const CRLF = '\r\n';

// Bộ phân tích tối giản: gỡ gấp dòng rồi tách tên/giá trị, không dùng gì của encode-*.
const parse = (block: string): { name: string; value: string }[] => {
  const out: { name: string; value: string }[] = [];
  for (const line of block.split(CRLF)) {
    if (/^[ \t]/.test(line)) out[out.length - 1]!.value += line;
    else out.push({ name: line.slice(0, line.indexOf(':')), value: line.slice(line.indexOf(':') + 1).trim() });
  }
  return out;
};

describe('SPEC-4/AC-55: tên hiển thị và tiêu đề đọc lại không đổi', () => {
  it('SPEC-4/AC-55 tên "Nguyễn Thị Ánh" trong From và tiêu đề "Báo cáo tháng 9" không đổi sau mã hóa rồi đọc lại', () => {
    const from = encodeAddressHeader('From', 'Nguyễn Thị Ánh', 'a@example.test');
    const subject = encodeTextHeader('Subject', 'Báo cáo tháng 9');
    const headers = parse([from, subject].join(CRLF));
    expect(headers.map((h) => h.name)).toEqual(['From', 'Subject']);
    expect(decodeEncodedWords(headers[0]!.value)).toBe('Nguyễn Thị Ánh <a@example.test>');
    expect(decodeEncodedWords(headers[1]!.value)).toBe('Báo cáo tháng 9');
    expect(`${from}${subject}`).toMatch(/^[\x20-\x7e\r\n]*$/);
  });

  it('SPEC-4/AC-55 tiêu đề dài có emoji: mỗi encoded-word dưới 75 ký tự, không tách ký tự, đọc lại đủ', () => {
    const text = `Báo cáo tháng 9 ${'Ánh 😀 Nguyễn '.repeat(12)}`.trim();
    const wire = encodeTextHeader('Subject', text);
    const [head, ...rest] = wire.split(CRLF);
    expect(head!.length).toBeLessThanOrEqual(998);
    expect(rest.length).toBeGreaterThan(0);
    for (const word of wire.match(/=\?UTF-8\?B\?[^?]*\?=/g)!) expect(word.length).toBeLessThanOrEqual(75);
    expect(decodeEncodedWords(parse(wire)[0]!.value)).toBe(text);
  });

  it('SPEC-4/AC-55 ASCII giữ nguyên, tên có dấu nháy được đặt trong quoted-string', () => {
    expect(encodeTextHeader('Subject', 'Hello world')).toBe('Subject: Hello world');
    expect(encodeAddressHeader('From', 'Doe, "J"', 'a@example.test')).toBe('From: "Doe, \\"J\\"" <a@example.test>');
    expect(encodeAddressHeader('From', '', 'a@example.test')).toBe('From: <a@example.test>');
  });
});

describe('SPEC-4/AC-87: tên đính kèm giữ nguyên ở thư gửi và ở lần tải lại', () => {
  it('SPEC-4/AC-87 "Báo cáo tháng 9.pdf" mã hóa RFC 2231 filename* rồi đọc lại đúng tên', () => {
    const wire = contentDisposition('Báo cáo tháng 9.pdf');
    expect(wire).toContain("filename*0*=UTF-8''");
    expect(wire).toMatch(/^[\x20-\x7e\r\n]*$/);
    const value = parse(wire)[0]!.value;
    expect(decodeFilename(value)).toBe('Báo cáo tháng 9.pdf');
    expect(contentTypeOf('Báo cáo tháng 9.pdf')).toBe('application/pdf');
  });

  it('SPEC-4/AC-87 tên dài chia chunk dưới 76 ký tự mỗi dòng, ghép lại đúng, không tách byte UTF-8', () => {
    const name = `${'Báo cáo tháng 9 😀 '.repeat(8)}.pdf`;
    const wire = contentDisposition(name);
    for (const line of wire.split(CRLF)) expect(line.length).toBeLessThanOrEqual(76);
    expect(wire).toContain('filename*1*=');
    expect(decodeFilename(parse(wire)[0]!.value)).toBe(name);
  });

  it('SPEC-4/AC-87 tên ASCII ngắn dùng filename="..." và thoát dấu nháy', () => {
    expect(contentDisposition('report.pdf')).toBe('Content-Disposition: attachment;\r\n filename="report.pdf"');
    expect(decodeFilename(parse(contentDisposition('a"b.txt'))[0]!.value)).toBe('a"b.txt');
  });

  it('SPEC-4/AC-87 sanitizeFilename bỏ đường dẫn và ký tự điều khiển, rỗng thì "attachment"', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('C:\\x\\y.pdf')).toBe('y.pdf');
    expect(sanitizeFilename('..')).toBe('attachment');
    expect(sanitizeFilename('\r\n')).toBe('attachment');
    expect(contentTypeOf('x.unknown')).toBe('application/octet-stream');
  });
});

// Chèn header: mọi ký tự ngắt dòng hay điều khiển trong giá trị không bao giờ sinh dòng header thêm.
const INJECTED = 'Bcc: evil@example.test';
const CONTROLS: [string, string][] = [
  ['CR', '\r'],
  ['LF', '\n'],
  ['CRLF', '\r\n'],
  ['NUL', '\u0000'],
  ['TAB', '\t'],
  ['U+007F', '\u007f'],
  ['U+0085', '\u0085'],
  ['U+2028', '\u2028'],
  ['U+2029', '\u2029'],
];
const onlyContinuations = (wire: string): void => {
  expect(wire).not.toMatch(/\r(?!\n)|(?<!\r)\n/);
  for (const line of wire.split(CRLF).slice(1)) expect(line).toMatch(/^[ \t]/);
  expect(parse(wire)).toHaveLength(1);
};

describe('SPEC-4/AC-55 chống chèn header (CR, LF, ký tự điều khiển)', () => {
  for (const [label, ch] of CONTROLS) {
    it(`SPEC-4/AC-55 ${label} trong tiêu đề ASCII không sinh dòng header thêm`, () => {
      const wire = encodeTextHeader('Subject', `Hi${ch}${INJECTED}`);
      onlyContinuations(wire);
      expect(decodeEncodedWords(parse(wire)[0]!.value)).toBe(`Hi${INJECTED}`);
    });
    it(`SPEC-4/AC-55 ${label} trong tiêu đề có dấu không sinh dòng header thêm`, () => {
      const wire = encodeTextHeader('Subject', `Báo${ch}${INJECTED}`);
      onlyContinuations(wire);
      expect(decodeEncodedWords(parse(wire)[0]!.value)).toBe(`Báo${INJECTED}`);
    });
    it(`SPEC-4/AC-55 ${label} trong tên hiển thị và địa chỉ không sinh dòng header thêm`, () => {
      onlyContinuations(encodeAddressHeader('From', `Ánh${ch}${INJECTED}`, `a@example.test${ch}${INJECTED}`));
      onlyContinuations(encodeAddressHeader('From', `Anh${ch}${INJECTED}`, `a@example.test${ch}${INJECTED}`));
    });
    it(`SPEC-4/AC-87 ${label} trong tên tệp không sinh dòng header thêm`, () => {
      const wire = contentDisposition(`a${ch}${INJECTED}.pdf`);
      onlyContinuations(wire);
      expect(sanitizeFilename(`a${ch}b.pdf`)).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
    });
  }

  it('SPEC-4/AC-55 sanitizeHeaderValue bỏ mọi ký tự điều khiển', () => {
    expect(sanitizeHeaderValue('a\r\nb\u0000c\u2028d\u0085e')).toBe('abcde');
  });
});

describe('SPEC-4/AC-55 tương đương mime-builder (cùng thuật toán, không lệch)', () => {
  const header = (raw: string, name: string): string => {
    const head = raw.slice(0, raw.indexOf('\r\n\r\n'));
    const rest = head.slice(head.indexOf(`${name}:`)).split(CRLF);
    const out = [rest[0]!];
    for (const line of rest.slice(1)) {
      if (!/^[ \t]/.test(line)) break;
      out.push(line);
    }
    return out.join(CRLF);
  };
  const subjects = ['Hello', 'Báo cáo tháng 9', `Dài ${'Ánh 😀 '.repeat(30)}`, 'x'.repeat(100), 'a\r\nBcc: x', ''];
  const names = ['', 'Doe', 'Doe, J', 'Nguyễn Thị Ánh', `Tên ${'Ánh '.repeat(40)}`, 'q"uo\\te'];
  for (const subject of subjects) {
    it(`SPEC-4/AC-55 Subject ${JSON.stringify(subject).slice(0, 30)} giống bộ dựng`, () => {
      const raw = buildMimeMessage({ from: { displayName: 'N', address: 'a@example.test' }, to: ['b@example.test'], subject, text: 'x' });
      expect(encodeTextHeader('Subject', subject)).toBe(header(raw, 'Subject'));
    });
  }
  for (const name of names) {
    it(`SPEC-4/AC-55 From ${JSON.stringify(name).slice(0, 30)} giống bộ dựng`, () => {
      const raw = buildMimeMessage({ from: { displayName: name, address: 'a@example.test' }, to: ['b@example.test'], subject: 's', text: 'x' });
      expect(encodeAddressHeader('From', name, 'a@example.test')).toBe(header(raw, 'From'));
    });
  }
  for (const filename of ['a.pdf', 'Báo cáo tháng 9.pdf', `${'Báo cáo '.repeat(12)}.pdf`, 'q"u\\o.txt', 'x'.repeat(61)]) {
    it(`SPEC-4/AC-87 Content-Disposition ${filename.slice(0, 20)} giống bộ dựng`, () => {
      const raw = buildMimeMessage({
        from: { displayName: 'N', address: 'a@example.test' },
        to: ['b@example.test'],
        subject: 's',
        text: 'x',
        attachments: [{ filename, content: new Uint8Array([1]) }],
      });
      const at = raw.indexOf('Content-Disposition:');
      expect(contentDisposition(filename)).toBe(raw.slice(at, raw.indexOf('\r\n\r\n', at)));
    });
  }
});

describe('SPEC-4/AC-55 hàm giải mã', () => {
  it('SPEC-4/AC-55 decodeEncodedWords nối các encoded-word liền nhau, bỏ khoảng trắng giữa chúng, giữ phần ASCII', () => {
    expect(decodeEncodedWords('=?UTF-8?B?QsOh?= =?UTF-8?B?byBjw6Fv?= x')).toBe('Báo cáo x');
    expect(decodeEncodedWords('=?UTF-8?Q?B=C3=A1o_c=C3=A1o?=')).toBe('Báo cáo');
    expect(decodeEncodedWords('plain')).toBe('plain');
  });
  it("SPEC-4/AC-87 decodeFilename đọc cả filename*=UTF-8''%XX một dòng và filename=\"...\"", () => {
    expect(decodeFilename("attachment; filename*=UTF-8''B%C3%A1o.pdf")).toBe('Báo.pdf');
    expect(decodeFilename('attachment; filename="x.pdf"')).toBe('x.pdf');
    expect(decodeFilename('attachment')).toBeUndefined();
  });
  it('SPEC-4/AC-55 parseHeaderBlock gỡ gấp dòng', () => {
    expect(parseHeaderBlock('A: 1\r\n 2\r\nB: x')).toEqual([
      { name: 'A', value: '1 2' },
      { name: 'B', value: 'x' },
    ]);
  });
});
