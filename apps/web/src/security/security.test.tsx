import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SafeHtml } from './SafeHtml';
import { SafeImage, SafeLink } from './SafeLink';
import { SafeText } from './SafeText';
import { safeHref, safeImageSrc } from './safe-url';

const pwned = () => (window as unknown as { __pwn?: number }).__pwn;

afterEach(() => {
  cleanup();
  delete (window as unknown as { __pwn?: number }).__pwn;
});

const SCRIPT = '<script>window.__pwn = 1</script>';

describe('hiển thị an toàn', () => {
  it('SPEC-4/AC-43: tiêu đề chứa thẻ script hiện dạng chữ và không script nào chạy', () => {
    const { container } = render(
      <>
        <SafeText value="Họp tuần" />
        <SafeText value={`Tiêu đề ${SCRIPT}`} />
      </>,
    );
    // Đối chứng dương: tiêu đề thường hiện trên trang, và tiêu đề độc hiện nguyên văn.
    expect(screen.getByText('Họp tuần')).toBeTruthy();
    expect(container.textContent).toContain(`Tiêu đề ${SCRIPT}`);
    expect(container.querySelector('script')).toBeNull();
    expect(pwned()).toBeUndefined();
  });

  it('SPEC-4/AC-44: link "javascript:alert(1)" không bấm được', () => {
    render(
      <>
        <SafeLink href="https://example.test/ok">link tốt</SafeLink>
        <SafeLink href="javascript:alert(1)">link xấu</SafeLink>
        <SafeLink href="mailto:a@example.test">thư</SafeLink>
        <SafeLink href="data:text/html,x">data</SafeLink>
      </>,
    );
    // Đối chứng dương: link http, https, mailto vẫn bấm được.
    const good = screen.getByText('link tốt');
    expect(good.getAttribute('href')).toBe('https://example.test/ok');
    expect(good.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('thư').getAttribute('href')).toBe('mailto:a@example.test');
    expect(screen.getByText('link xấu').hasAttribute('href')).toBe(false);
    expect(screen.getByText('data').hasAttribute('href')).toBe(false);
    expect(safeHref('java\tscript:alert(1)')).toBeUndefined();
    expect(safeHref(' javascript:alert(1)')).toBeUndefined();
  });

  it('SPEC-4/AC-79: thân thư, tên file, tên hiển thị và ảnh không chạy handler hay tạo phần tử độc', () => {
    const { container } = render(
      <>
        <SafeHtml html={'<p>nội dung thư</p><img src=x onerror="window.__pwn=1">' + SCRIPT} />
        <SafeText value={`báo-cáo${SCRIPT}.pdf`} />
        <SafeText value={`Nguyễn ${SCRIPT}`} />
        <SafeImage src="javascript:window.__pwn=1" alt="a" />
        <SafeImage src="data:image/png;base64,AAAA" alt="b" />
        <SafeImage src="https://img.test/p.png" alt="ảnh tốt" />
      </>,
    );
    // Đối chứng dương: mỗi giá trị hiện trên trang.
    expect(screen.getByText('nội dung thư')).toBeTruthy();
    expect(container.textContent).toContain(`báo-cáo${SCRIPT}.pdf`);
    expect(container.textContent).toContain(`Nguyễn ${SCRIPT}`);
    expect(screen.getByAltText('ảnh tốt').getAttribute('src')).toBe('https://img.test/p.png');
    // Không phần tử độc, không handler.
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(pwned()).toBeUndefined();
    expect(safeImageSrc('data:image/png;base64,AAAA')).toBeUndefined();
    expect(safeImageSrc('mailto:a@example.test')).toBeUndefined();
  });
});
