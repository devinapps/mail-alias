import { describe, expect, it } from 'vitest';
import { decodeSnippet } from '../../src/mail/snippet-text';

describe('decodeSnippet (báo cáo kiểm thử U3)', () => {
  it('giải mã entity thường gặp của snippet Gmail', () => {
    expect(decodeSnippet('Tentatively Accepted: 6666 &quot;Maybe&quot; &lt;tung.pham@inapps.net&gt; A &amp; B&#39;s')).toBe(
      'Tentatively Accepted: 6666 "Maybe" <tung.pham@inapps.net> A & B\'s',
    );
  });
  it('mã số thập phân và thập lục phân', () => {
    expect(decodeSnippet('&#60;x&#x3E; &#x1F600;')).toBe('<x> 😀');
  });
  it('giải mã đúng một lượt: &amp;lt; thành &lt;', () => {
    expect(decodeSnippet('&amp;lt;')).toBe('&lt;');
  });
  it('entity lạ hoặc mã không hợp lệ giữ nguyên; không có snippet thì rỗng', () => {
    expect(decodeSnippet('&foo; &#0; &#xD800;')).toBe('&foo; &#0; &#xD800;');
    expect(decodeSnippet(undefined)).toBe('');
  });
});
