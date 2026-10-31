import { describe, expect, it } from 'vitest';
import { resolveLink } from './drive-link';
import { linkify } from './linkify';

const links = (text: string) => linkify(text).filter((part) => part.href !== undefined);
const joined = (text: string) => linkify(text).map((part) => part.text).join('');

describe('linkify', () => {
  it('SPEC-3/AC-49: "See https://x.com/a." thành link https://x.com/a, dấu chấm cuối ở lại trong văn bản', () => {
    expect(links('See https://x.com/a.')).toEqual([{ text: 'https://x.com/a', href: 'https://x.com/a' }]);
    expect(joined('See https://x.com/a.')).toBe('See https://x.com/a.');
  });

  it('SPEC-3/AC-49: "<https://x.com>" thành link https://x.com, hai dấu ngoặc nhọn ở lại trong văn bản', () => {
    expect(links('<https://x.com>')).toEqual([{ text: 'https://x.com', href: 'https://x.com' }]);
    expect(joined('<https://x.com>')).toBe('<https://x.com>');
  });

  it('SPEC-3/AC-49: "?q=(a)" giữ ")" trong link vì ngoặc cân bằng', () => {
    expect(links('https://x.com/?q=(a)')).toEqual([{ text: 'https://x.com/?q=(a)', href: 'https://x.com/?q=(a)' }]);
    expect(joined('https://x.com/?q=(a)')).toBe('https://x.com/?q=(a)');
  });

  it('SPEC-3/AC-49: dấu câu, dấu nháy và ngoặc bao ở cuối ra ngoài link, không ký tự nào bị mất', () => {
    const cases: Array<[string, string]> = [
      ['(see https://x.com/a)', 'https://x.com/a'],
      ['"https://x.com/a",', 'https://x.com/a'],
      ["'https://x.com/a'.", 'https://x.com/a'],
      ['https://x.com/a?!.,;:', 'https://x.com/a'],
      ['[https://x.com/a]', 'https://x.com/a'],
      ['https://x.com/a)).', 'https://x.com/a'],
      ['http://x.com/a b', 'http://x.com/a'],
    ];
    for (const [text, href] of cases) {
      expect(links(text), text).toEqual([{ text: href, href }]);
      expect(joined(text), text).toBe(text);
    }
  });

  it('SPEC-3/AC-49: ngoặc kép cong, dấu ba chấm và dấu câu CJK ở cuối ra ngoài link, kể cả lặp lại; ngoặc kép mở đứng trước không thuộc link', () => {
    const cases: Array<[string, string]> = [
      ['\u201chttps://x.com/a\u201d', 'https://x.com/a'],
      ['\u2018https://x.com/a\u2019', 'https://x.com/a'],
      ['https://x.com/a\u2026', 'https://x.com/a'],
      ['https://x.com/a\u3002', 'https://x.com/a'],
      ['https://x.com/a\uff0c', 'https://x.com/a'],
      ['https://x.com/a\u3001\uff1b\uff1a\uff01\uff1f', 'https://x.com/a'],
      ['\u300chttps://x.com/a\u300d', 'https://x.com/a'],
      ['\u300ehttps://x.com/a\u300f', 'https://x.com/a'],
      ['https://x.com/a\u201d\u201d\u2026\u2026.', 'https://x.com/a'],
      ['See \u201chttps://x.com/a\u201d\u2026 ok', 'https://x.com/a'],
    ];
    for (const [text, href] of cases) {
      expect(links(text), text).toEqual([{ text: href, href }]);
      expect(joined(text), text).toBe(text);
    }
  });

  it('SPEC-3/AC-49: nhiều link trong một đoạn và xuống dòng được giữ nguyên', () => {
    const text = 'a https://x.com/1,\nb http://y.org/2) c';
    expect(links(text).map((part) => part.href)).toEqual(['https://x.com/1', 'http://y.org/2']);
    expect(joined(text)).toBe(text);
  });

  it('SPEC-3/AC-48: chỉ http và https thành link: javascript:, data:, "java<TAB>script:", mailto:, ftp: và "http://" trống giữ dạng văn bản', () => {
    for (const text of ['javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<b>x</b>', 'mailto:a@b.test', 'ftp://x.com/a', 'http://', 'https://']) {
      expect(links(text), text).toEqual([]);
      expect(joined(text), text).toBe(text);
    }
  });
});

describe('resolveLink (link Drive, Docs, Sheets)', () => {
  it('SPEC-3/AC-50: docs.google.com/document/d/abc mở trình xem Drive của app, đích mang địa chỉ gốc', () => {
    const result = resolveLink('https://docs.google.com/document/d/abc');
    expect(result.kind).toBe('drive');
    if (result.kind === 'drive') expect(result.href).toBe(`/drive/view?url=${encodeURIComponent('https://docs.google.com/document/d/abc')}`);
  });

  it('SPEC-3/AC-50: drive.google.com và sheets.google.com cũng mở trình xem; docs.google.com.evil.test/x mở như link ngoài', () => {
    expect(resolveLink('https://drive.google.com/file/d/1/view').kind).toBe('drive');
    expect(resolveLink('https://docs.google.com/spreadsheets/d/1').kind).toBe('drive');
    expect(resolveLink('https://docs.google.com.evil.test/x')).toEqual({ kind: 'external', href: 'https://docs.google.com.evil.test/x' });
  });

  it('SPEC-3/AC-50: host giả (userinfo, hậu tố, tiền tố, dấu chấm cuối, google.com không phải file) mở như link ngoài', () => {
    for (const href of [
      'https://docs.google.com@evil.test/x',
      'https://evil-docs.google.com.test/x',
      'https://notgoogle.com/document/d/abc',
      'https://docs.google.com.evil.test/document/d/abc',
      'https://docs.google.com./document/d/abc',
      'https://mail.google.com/mail',
      'https://google.com/search?q=docs',
    ]) {
      expect(resolveLink(href).kind, href).toBe('external');
    }
  });

  it('SPEC-3/AC-48: scheme ngoài http, https, mailto bị chặn; mailto là link ngoài', () => {
    for (const href of ['javascript:alert(1)', 'java\tscript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', '//evil.test/x', '/relative', '', 'vbscript:x']) {
      expect(resolveLink(href).kind, href).toBe('blocked');
    }
    expect(resolveLink('mailto:a@b.test').kind).toBe('external');
  });
});
