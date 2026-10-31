import { describe, expect, it } from 'vitest';
import { normalizeHtml } from '../../src/mail/html-normalize';
import { sanitizeHtml } from '../../src/mail/html-sanitizer';
import { testAddress } from '../support/accounts';

// PLAN-4/TK-14, DSN-1/RZ-66, RZ-67: HTML của thư được chuẩn hóa rồi làm sạch ở server bằng danh sách cho phép.

const ALLOWED_TAGS = new Set([
  'a', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p', 'pre', 's', 'strike',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
]);
const ALLOWED_ATTRIBUTES = new Set(['href', 'target', 'rel']);

// Bất biến của mọi đầu ra: chỉ còn phần tử trong danh sách cho phép, chỉ thuộc tính href, target, rel, và mọi href là http, https hay mailto.
function expectSafe(output: string): void {
  for (const tag of output.matchAll(/<\s*\/?\s*([a-z0-9]+)([^>]*)>/gi)) {
    expect(ALLOWED_TAGS.has(tag[1]!.toLowerCase()), `phần tử ${tag[1]} trong ${output}`).toBe(true);
    for (const attribute of tag[2]!.matchAll(/\s([^\s=]+)\s*=/g)) {
      expect(ALLOWED_ATTRIBUTES.has(attribute[1]!.toLowerCase()), `thuộc tính ${attribute[1]} trong ${output}`).toBe(true);
    }
    const href = /\shref="([^"]*)"/.exec(tag[2]!)?.[1];
    if (href !== undefined) {
      expect(href, output).toMatch(/^(https?:|mailto:)/i);
      expect(tag[2], output).toContain('target="_blank"');
      expect(tag[2], output).toContain('rel="noopener noreferrer"');
    }
  }
  expect(output, 'phần tử mở lẻ loi').not.toMatch(/<[^>]*$/);
  expect(output.toLowerCase()).not.toMatch(/javascript:|vbscript:|data:|expression\(/);
}

describe('làm sạch HTML ở server (PLAN-4/TK-14)', () => {
  it('SPEC-3/AC-48 img onerror, svg onload, iframe onload, link javascript:, java<TAB>script:, data:, ảnh từ xa, class và id bị gỡ; link https mở tab mới an toàn', () => {
    const payload = [
      '<img src="x" onerror="alert(1)">',
      '<svg onload="alert(1)"></svg>',
      '<iframe onload="alert(1)" src="https://frame.test/x"></iframe>',
      '<a href="javascript:alert(1)">chu-js</a>',
      '<a href="java\tscript:alert(1)">chu-tab</a>',
      '<a href="data:text/html,<script>alert(1)</script>">chu-data</a>',
      '<img src="https://tracker.test/pixel.gif">',
      '<p class="lop" id="dinh-danh">doan-van</p>',
      '<a href="https://ok.test/trang">link-https</a>',
    ].join('');

    const output = sanitizeHtml(payload);

    expectSafe(output);
    expect(output).not.toMatch(/onerror|onload|<img|<svg|<iframe|tracker\.test|frame\.test|class=|id=/i);
    // Hai link "java<TAB>script:" và "data:" hiện dạng văn bản: chữ còn, thẻ a không còn; chỉ link https còn là link.
    expect(output).toContain('chu-tab');
    expect(output).toContain('chu-data');
    expect(output).toContain('chu-js');
    expect(output.match(/<a[ >]/g)).toHaveLength(1);
    expect(output).toContain('<a href="https://ok.test/trang" target="_blank" rel="noopener noreferrer">link-https</a>');
    expect(output).toContain('<p>doan-van</p>');
  });

  const classics: Array<[string, string]> = [
    ['script', '<script>alert(1)</script>'],
    ['script có src', '<script src="https://evil.test/x.js"></script>'],
    ['img onerror không nháy', '<img src=x onerror=alert(1)>'],
    ['javascript: trong href', '<a href="javascript:alert(1)">x</a>'],
    ['javascript: viết hoa lẫn thường', '<a href="JaVaScRiPt:alert(1)">x</a>'],
    ['javascript: bằng thực thể số', '<a href="&#106;avascript:alert(1)">x</a>'],
    ['javascript: bằng thực thể hex không dấu chấm phẩy', '<a href="&#x6A avascript:alert(1)">x</a>'],
    ['javascript: có khoảng trắng đầu', '<a href=" \n javascript:alert(1)">x</a>'],
    ['javascript: có ký tự điều khiển', '<a href="\u0001javascript:alert(1)">x</a>'],
    ['vbscript:', '<a href="vbscript:msgbox(1)">x</a>'],
    ['data: html base64', '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>'],
    ['data: ảnh', '<img src="data:image/png;base64,iVBORw0KGgo=">'],
    ['ảnh cid', '<img src="cid:abc123">'],
    ['link tương đối giao thức', '<a href="//evil.test/x">x</a>'],
    ['link tương đối', '<a href="/duong-dan">x</a>'],
    ['svg onload', '<svg onload=alert(1)>'],
    ['svg chứa script', '<svg><script>alert(1)</script></svg>'],
    ['svg link xlink', '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>'],
    ['svg animate', '<svg><animate onbegin=alert(1) attributeName=x dur=1s>'],
    ['style expression', '<div style="width:expression(alert(1))">x</div>'],
    ['style url javascript', '<p style="background:url(javascript:alert(1))">x</p>'],
    ['thẻ style', '<style>@import "https://evil.test/x.css"; body{background:url(https://evil.test/p)}</style>x'],
    ['iframe javascript', '<iframe src="javascript:alert(1)"></iframe>'],
    ['iframe srcdoc', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ['frameset', '<frameset><frame src="https://evil.test/"></frameset>'],
    ['form', '<form action="javascript:alert(1)"><input name=a><button>go</button></form>'],
    ['input autofocus onfocus', '<input onfocus=alert(1) autofocus>'],
    ['meta refresh', '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">'],
    ['base', '<base href="https://evil.test/">'],
    ['link stylesheet', '<link rel="stylesheet" href="https://evil.test/x.css">'],
    ['object', '<object data="javascript:alert(1)"></object>'],
    ['embed', '<embed src="https://evil.test/x.swf">'],
    ['body onload', '<body onload=alert(1)>x</body>'],
    ['details ontoggle', '<details open ontoggle=alert(1)>x</details>'],
    ['onclick trên link https', '<a href="https://ok.test" onclick="alert(1)">x</a>'],
    ['thuộc tính dính liền nhau', '<a href="https://ok.test"target=_self onmouseover=alert(1)>x</a>'],
    ['thẻ lồng và hỏng', '<scr<script>ipt>alert(1)</scr</script>ipt>'],
    ['dấu nhỏ hơn lẻ', '<<script>alert(1)//<</script>'],
    ['không đóng nháy', '<img src="x onerror=alert(1)>'],
    ['mXSS qua math và style', '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">'],
    ['noscript', '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>'],
    ['template', '<template><script>alert(1)</script></template>'],
    ['bình luận có điều kiện', '<!--[if mso]><script>alert(1)</script><![endif]-->'],
    ['CDATA', '<![CDATA[<script>alert(1)</script>]]>'],
    ['textarea chứa thẻ', '<textarea></textarea><img src=x onerror=alert(1)>'],
    ['select option', '<select><option onclick=alert(1)>x</option></select>'],
  ];

  it.each(classics)('SPEC-3/AC-48 payload XSS kinh điển bị gỡ hết: %s', (_name, payload) => {
    const output = sanitizeHtml(payload);
    expect(output.toLowerCase()).not.toMatch(/<\s*(script|img|svg|iframe|form|object|embed|meta|style)|\son[a-z]+\s*=|\sstyle\s*=/);
    expectSafe(output);
    // Bọc trong thẻ cho phép (đầu ra trước có thể bị phân tích khác khi nằm trong bảng, đoạn, link).
    expectSafe(sanitizeHtml(`<p>${payload}</p>`));
    expectSafe(sanitizeHtml(`<table><tr><td>${payload}</td></tr></table>`));
    expectSafe(sanitizeHtml(`<a href="https://ok.test">${payload}</a>`));
  });

  it('SPEC-3/AC-48 nội dung bên trong script, style, svg, iframe và object không lọt ra làm chữ', () => {
    const output = sanitizeHtml('<p>giu-lai</p><script>chu-script</script><style>chu-style</style><svg><text>chu-svg</text></svg><iframe>chu-frame</iframe><object>chu-object</object>');
    expect(output).toBe('<p>giu-lai</p>');
  });

  it('SPEC-3/AC-48 chữ trong form còn lại dạng văn bản, ô nhập và nút bị gỡ', () => {
    const output = sanitizeHtml('<form action="https://evil.test"><p>Ho ten</p><input name="a" value="v"><button>Gui</button></form>');
    expectSafe(output);
    expect(output).toBe('<p>Ho ten</p>Gui');
  });

  it('SPEC-3/AC-48 link mailto được giữ với target và rel an toàn; http cũng giữ', () => {
    const mail = testAddress('lien-he');
    const output = sanitizeHtml(`<a href="mailto:${mail}">gui thu</a> <a href="http://ok.test/a?b=1&amp;c=2">http</a>`);
    expect(output).toBe(
      `<a href="mailto:${mail}" target="_blank" rel="noopener noreferrer">gui thu</a> <a href="http://ok.test/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">http</a>`,
    );
  });

  it('SPEC-3/AC-48 target và rel do thư đặt bị ghi đè bằng giá trị an toàn', () => {
    const output = sanitizeHtml('<a href="https://ok.test" target="_self" rel="opener">x</a>');
    expect(output).toBe('<a href="https://ok.test" target="_blank" rel="noopener noreferrer">x</a>');
  });

  it('SPEC-3/AC-48 phần tử vô hại trong danh sách cho phép được giữ: đoạn, tiêu đề, danh sách, bảng, nhấn mạnh', () => {
    const html =
      '<h1>T</h1><p>a <em>b</em> <strong>c</strong></p><ul><li>x</li></ul><ol><li>y</li></ol><table><thead><tr><th>h</th></tr></thead><tbody><tr><td>d</td></tr></tbody></table><blockquote>q</blockquote>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it('SPEC-3/AC-49 mỗi div một dòng: các div liên tiếp của chữ ký vẫn là các phần tử khối riêng, xuống dòng trong mã không thành dòng trống', () => {
    const output = sanitizeHtml('<div>Tran Van A</div>\n<div>Giam doc</div>\r\n<div>Cong ty X</div>');
    expect(output).toBe('<div>Tran Van A</div> <div>Giam doc</div> <div>Cong ty X</div>');
    expect(output).not.toMatch(/[\r\n]/);
  });

  it('SPEC-3/AC-49 chữ font-weight 700 thành thẻ đậm và không còn thuộc tính style', () => {
    const output = sanitizeHtml('<div>Tran <span style="font-weight:700">Van</span> A</div>');
    expect(output).toBe('<div>Tran <strong>Van</strong> A</div>');
    expect(output).not.toContain('style');
  });

  it('SPEC-3/AC-49 đậm, nghiêng, gạch chân, gạch ngang bằng inline style thành thẻ; nhiều kiểu trên một phần tử thành các thẻ lồng nhau', () => {
    const cases: Array<[string, string]> = [
      ['<span style="font-weight: bold">a</span>', '<strong>a</strong>'],
      ['<span style="FONT-WEIGHT:600">a</span>', '<strong>a</strong>'],
      ['<span style="font-weight:400">a</span>', 'a'],
      ['<span style="font-weight:normal">a</span>', 'a'],
      ['<span style="font-style:italic">a</span>', '<em>a</em>'],
      ['<span style="text-decoration:underline">a</span>', '<u>a</u>'],
      ['<span style="text-decoration: line-through">a</span>', '<s>a</s>'],
      ['<span style="text-decoration-line:underline line-through">a</span>', '<u><s>a</s></u>'],
      ['<span style="color:red;font-weight:700;font-style:italic">a</span>', '<strong><em>a</em></strong>'],
      ['<p style="font-weight:700">a</p>', '<p><strong>a</strong></p>'],
      ['<span style="font-weight:700" class="c" id="i" onclick="alert(1)">a</span>', '<strong>a</strong>'],
    ];
    for (const [input, expected] of cases) expect(sanitizeHtml(input), input).toBe(expected);
  });

  it('SPEC-3/AC-49 phụ (review): thẻ b hay strong có font-weight không đậm (Google Docs bọc cả nội dung dán) bị bỏ thẻ mở và thẻ đóng, giữ nội dung; không style thì giữ nguyên', () => {
    for (const style of ['font-weight:normal', 'font-weight: normal !important', 'font-weight:400', 'font-weight:500', 'font-weight:599', 'font-weight:lighter', 'FONT-WEIGHT : Normal']) {
      expect(sanitizeHtml(`<b style="${style}" id="docs-internal-guid-1"><p>Noi dung</p><div>Hai</div></b>`), style).toBe('<p>Noi dung</p><div>Hai</div>');
      expect(sanitizeHtml(`<strong style="${style}">a</strong>`), style).toBe('a');
    }
    // Chỉ bỏ khung bọc, định dạng khác của cùng phần tử vẫn thành thẻ; thẻ b lồng bên trong có đậm thật vẫn giữ.
    expect(sanitizeHtml('<b style="font-weight:normal;font-style:italic">a</b>')).toBe('<em>a</em>');
    expect(sanitizeHtml('<b style="font-weight:normal">x <b>y</b> z</b>')).toBe('x <b>y</b> z');
    expect(sanitizeHtml('<b style="font-weight:normal">a<p>b')).toBe('a<p>b</p>');
    // Đối chứng: không style, style khác hay đậm thật vẫn đậm.
    expect(sanitizeHtml('<b>a</b>')).toBe('<b>a</b>');
    expect(sanitizeHtml('<b style="color:red">a</b>')).toBe('<b>a</b>');
    expect(sanitizeHtml('<strong>a</strong>')).toBe('<strong>a</strong>');
    expect(sanitizeHtml('<b style="font-weight:600">a</b>')).toContain('<strong>a</strong>');
    expect(sanitizeHtml('<b style="font-weight:bold">a</b>')).toContain('<strong>a</strong>');
  });

  it('SPEC-3/AC-49 đóng thẻ đúng khi phần tử có style chứa phần tử lồng và khi thiếu thẻ đóng', () => {
    expect(sanitizeHtml('<div style="font-weight:700">a <span style="font-style:italic">b</span> c</div>d')).toBe(
      '<div><strong>a <em>b</em> c</strong></div>d',
    );
    expect(sanitizeHtml('<span style="font-weight:700">chua dong')).toBe('<strong>chua dong</strong>');
    expect(sanitizeHtml('<br style="font-weight:700">x')).toBe('<br />x');
  });

  it('SPEC-3/AC-49 xuống dòng trong mã HTML thành dấu cách, giữ nguyên trong pre', () => {
    expect(normalizeHtml('<p>dong 1\ndong 2\r\ndong 3\rdong 4</p>')).toBe('<p>dong 1 dong 2 dong 3 dong 4</p>');
    expect(sanitizeHtml('<p title="a\nb">x\ny</p>')).toBe('<p>x y</p>');
    expect(sanitizeHtml('<pre>a\nb</pre>\n<p>c\nd</p>')).toBe('<pre>a\nb</pre> <p>c d</p>');
  });

  it('SPEC-3/AC-48 thư lồng hàng chục nghìn thẻ chưa đóng không treo máy chủ: xong dưới 2 giây, chữ còn, không còn thẻ nào', () => {
    const start = Date.now();
    const output = sanitizeHtml('<div style="font-weight:700">noi-dung-sau-tam'.repeat(60_000));
    expect(Date.now() - start).toBeLessThan(2000);
    expect(output).toContain('noi-dung-sau-tam');
    expectSafe(output);
    // Lồng sâu vừa phải (thư thật) vẫn giữ thẻ, tới giới hạn 100 tầng của đầu ra.
    const deep = sanitizeHtml(`${'<div>'.repeat(150)}x${'</div>'.repeat(150)}`);
    expect(deep.match(/<div>/g)).toHaveLength(100);
    expect(deep).toContain('x');
  });

  it('SPEC-3/AC-49 phần tử có style không thể bẻ cong phép làm sạch: payload trong thuộc tính style không sinh thẻ nào ngoài thẻ nhấn mạnh', () => {
    const output = sanitizeHtml('<span style="font-weight:700;background:url(javascript:alert(1))" onmouseover="alert(1)">x</span>');
    expect(output).toBe('<strong>x</strong>');
  });
});
