import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageBody } from './MessageBody';
import { renderSafeHtml } from './html-render';

afterEach(cleanup);

// Trả về chính vùng nội dung (testid "content"), không gồm khung chứa của testing-library.
const show = (html: string) => {
  const { container } = render(<MessageBody content={html} contentType="html" />);
  return container.querySelector('[data-testid="content"]') as HTMLElement;
};

// Tập payload XSS kinh điển (SPEC-3/AC-48): mỗi cái phải không còn phần tử nguy hiểm, handler, scheme lạ nào.
const PAYLOADS: Array<[string, string]> = [
  ['script', '<script>window.__pwn = 1</script>x'],
  ['img onerror', '<img src=x onerror="window.__pwn=1">'],
  ['img remote', '<img src="https://img.test/p.png">'],
  ['svg onload', '<svg onload="window.__pwn=1"><circle/></svg>'],
  ['svg script', '<svg><script>window.__pwn=1</script></svg>'],
  ['iframe onload', '<iframe src="https://evil.test" onload="window.__pwn=1"></iframe>'],
  ['iframe srcdoc', '<iframe srcdoc="<script>window.__pwn=1</script>"></iframe>'],
  ['object', '<object data="https://evil.test/x.swf"></object>'],
  ['embed', '<embed src="https://evil.test/x.swf">'],
  ['form', '<form action="https://evil.test"><input name=a><button>go</button></form>'],
  ['style tag', '<style>body{display:none}</style>x'],
  ['style attr', '<p style="background:url(https://img.test/x)">x</p>'],
  ['body onload', '<body onload="window.__pwn=1">x</body>'],
  ['div onmouseover', '<div onmouseover="window.__pwn=1" class="c" id="i">x</div>'],
  ['a onclick', '<a href="https://x.com" onclick="window.__pwn=1">x</a>'],
  ['math', '<math><mi xlink:href="javascript:window.__pwn=1">x</mi></math>'],
  ['mxss noscript', '<noscript><p title="</noscript><img src=x onerror=window.__pwn=1>"></noscript>'],
  ['mxss svg style', '<svg></p><style><a id="</style><img src=x onerror=window.__pwn=1>">'],
  ['template', '<template><img src=x onerror="window.__pwn=1"></template>'],
  ['meta refresh', '<meta http-equiv="refresh" content="0;url=javascript:window.__pwn=1">'],
  ['base', '<base href="https://evil.test/">'],
  ['link tag', '<link rel="stylesheet" href="https://evil.test/x.css">'],
  ['href on p', '<p href="https://x.com" target="_blank" rel="opener">x</p>'],
  ['data attr','<p data-x="1" aria-label="x" contenteditable>x</p>'],
];

describe('HTML từ server qua DOMPurify lần hai', () => {
  it('SPEC-3/AC-48: mọi payload kinh điển bị gỡ: không phần tử nguy hiểm, handler, class, id, style nào còn', () => {
    const w = window as unknown as { __pwn?: number };
    for (const [name, payload] of PAYLOADS) {
      w.__pwn = undefined;
      const container = show(payload);
      expect(container.querySelector('script, img, svg, iframe, object, embed, form, input, style, meta, base, link, math, template, noscript, body'), name).toBeNull();
      for (const element of container.querySelectorAll('*')) {
        const attributes = [...element.attributes].map((attribute) => attribute.name);
        expect(
          attributes.filter((attribute) => !['href', 'target', 'rel'].includes(attribute)),
          `${name}: <${element.tagName}>`,
        ).toEqual([]);
        if (element.tagName !== 'A') expect(attributes, `${name}: <${element.tagName}>`).toEqual([]);
      }
      expect(w.__pwn, name).toBeUndefined();
      cleanup();
    }
  });

  it('SPEC-3/AC-48: 0 request ảnh từ xa; không phần tử img nào được tạo', () => {
    const create = vi.spyOn(document, 'createElement');
    const container = show('<img src="https://img.test/a.png"><p>chữ</p><img src="javascript:alert(1)"><img src="data:image/png;base64,AAAA">');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('chữ');
    expect(create.mock.calls.filter(([tag]) => tag === 'img')).toEqual([]);
    create.mockRestore();
  });

  it('SPEC-3/AC-48: link "javascript:", "java<TAB>script:" và "data:" hiện dạng văn bản, không còn href', () => {
    const container = show(
      '<a href="javascript:alert(1)">js</a> <a href="java&#9;script:alert(1)">tab</a> <a href="java\tscript:alert(1)">rawtab</a> <a href="data:text/html,x">data</a> <a href="vbscript:x">vb</a> <a href="//evil.test">rel</a> <a href="ftp://x.test/f">ftp</a> <a href="tel:123">tel</a> <a href="/relative">path</a>',
    );
    for (const text of ['js', 'tab', 'rawtab', 'data', 'vb', 'rel', 'ftp', 'tel', 'path']) expect(container.textContent).toContain(text);
    for (const anchor of container.querySelectorAll('a')) expect(anchor.getAttribute('href')).toBeNull();
    expect(container.innerHTML).not.toMatch(/javascript:|data:text|vbscript:/i);
  });

  it('SPEC-3/AC-48: link https mở tab mới với rel noopener noreferrer; link mailto cũng vậy; thuộc tính do thư đặt bị ghi đè', () => {
    const container = show('<a href="https://x.com/a" target="_top" rel="opener">a</a> <a href="mailto:a@b.test">m</a>');
    const [https, mailto] = [...container.querySelectorAll('a')] as HTMLAnchorElement[];
    expect(https?.getAttribute('href')).toBe('https://x.com/a');
    expect(https?.getAttribute('target')).toBe('_blank');
    expect(https?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(mailto?.getAttribute('href')).toBe('mailto:a@b.test');
    expect(mailto?.getAttribute('target')).toBe('_blank');
    expect(mailto?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('SPEC-3/AC-48: DOMPurify lần hai tự chặn khi server để lọt payload; nội dung hiền (đoạn, danh sách, bảng, đậm) còn nguyên', () => {
    const html = '<p>một</p><ul><li><b>hai</b></li></ul><table><tbody><tr><td>ba</td></tr></tbody></table><blockquote>bốn</blockquote>';
    expect(renderSafeHtml(html)).toBe(html);
    expect(renderSafeHtml('<p onclick="x()">a</p><img src=x>')).toBe('<p>a</p>');
  });

  it('SPEC-3/AC-49: mỗi div một dòng và chữ đậm là thẻ b không có style (HTML đã làm sạch đi qua nguyên vẹn)', () => {
    const container = show('<div>Trân trọng,</div><div><b>An</b></div><div>Phòng IT</div>');
    expect([...container.querySelectorAll('div > div')].map((div) => div.textContent)).toEqual(['Trân trọng,', 'An', 'Phòng IT']);
    expect(container.querySelector('b')?.textContent).toBe('An');
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('SPEC-3/AC-50: link docs.google.com/document/d/abc trong HTML mở trình xem Drive của app (cùng tab); docs.google.com.evil.test mở như link ngoài', () => {
    const container = show('<a href="https://docs.google.com/document/d/abc">doc</a> <a href="https://docs.google.com.evil.test/x">evil</a>');
    const [doc, evil] = [...container.querySelectorAll('a')] as HTMLAnchorElement[];
    expect(doc?.getAttribute('href')).toBe(`/drive/view?url=${encodeURIComponent('https://docs.google.com/document/d/abc')}`);
    expect(doc?.getAttribute('target')).toBeNull();
    expect(evil?.getAttribute('href')).toBe('https://docs.google.com.evil.test/x');
    expect(evil?.getAttribute('target')).toBe('_blank');
    expect(evil?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('văn bản thuần qua linkify', () => {
  const showText = (content: string) => render(<MessageBody content={content} contentType="text" />).container;

  it('SPEC-3/AC-49: "See https://x.com/a.", "<https://x.com>", "?q=(a)" thành link đúng, giữ ")" và không mất ký tự', () => {
    const text = 'See https://x.com/a.\n<https://x.com>\nhttps://x.com/?q=(a)';
    const container = showText(text);
    const anchors = [...container.querySelectorAll('a')] as HTMLAnchorElement[];
    expect(anchors.map((anchor) => anchor.getAttribute('href'))).toEqual(['https://x.com/a', 'https://x.com', 'https://x.com/?q=(a)']);
    expect(anchors.map((anchor) => anchor.textContent)).toEqual(['https://x.com/a', 'https://x.com', 'https://x.com/?q=(a)']);
    expect(container.textContent).toBe(text);
  });

  it('SPEC-3/AC-48: link https trong văn bản thuần mở tab mới với rel noopener noreferrer; mã HTML trong văn bản không thành thẻ', () => {
    const container = showText('<img src=x onerror=alert(1)> https://x.com/a');
    const anchor = container.querySelector('a') as HTMLAnchorElement;
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror=alert(1)> https://x.com/a');
  });

  it('SPEC-3/AC-50: docs.google.com/document/d/abc trong văn bản thuần mở trình xem Drive của app; docs.google.com.evil.test/x mở như link ngoài', () => {
    const container = showText('https://docs.google.com/document/d/abc và https://docs.google.com.evil.test/x');
    const [doc, evil] = [...container.querySelectorAll('a')] as HTMLAnchorElement[];
    expect(doc?.getAttribute('href')).toBe(`/drive/view?url=${encodeURIComponent('https://docs.google.com/document/d/abc')}`);
    expect(doc?.getAttribute('target')).toBeNull();
    expect(evil?.getAttribute('href')).toBe('https://docs.google.com.evil.test/x');
    expect(evil?.getAttribute('target')).toBe('_blank');
  });
});
