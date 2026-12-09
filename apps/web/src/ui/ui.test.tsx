import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { ErrorBanner } from './ErrorBanner';
import { Skeleton } from './Skeleton';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// PLAN-6/TK-02, PLAN-6/CMP-02, SPEC-5/R-02: thành phần dùng chung cho trạng thái đang tải, rỗng và lỗi.
describe('thành phần dùng chung (PLAN-6/CMP-02)', () => {
  // vitest chạy không bật globals nên Testing Library không tự dọn DOM giữa các test.
  afterEach(cleanup);

  it('PLAN-6/CMP-02 Skeleton hiện đúng 5 dòng mặc định, ẩn với trình đọc màn hình và có chữ báo đang tải', () => {
    const { container } = render(<Skeleton label="Đang tải…" />);
    expect(container.querySelectorAll('[data-skeleton-row]')).toHaveLength(5);
    expect(container.querySelector('[data-skeleton-row]')?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Đang tải…');
  });

  it('PLAN-6/CMP-02 Skeleton nhận số dòng khác', () => {
    const { container } = render(<Skeleton label="Đang tải…" rows={3} />);
    expect(container.querySelectorAll('[data-skeleton-row]')).toHaveLength(3);
  });

  it('PLAN-6/CMP-02 EmptyState hiện câu giải thích và không có nút nào', () => {
    render(<EmptyState message="Bạn chưa gửi thư nào." />);
    expect(screen.getByText('Bạn chưa gửi thư nào.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('PLAN-6/CMP-02 ErrorBanner là alert, có nút Thử lại gọi onRetry', () => {
    const onRetry = vi.fn();
    render(<ErrorBanner message="Chưa tải được." retryLabel="Try again" onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('Chưa tải được.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('PLAN-6/CMP-02 ErrorBanner không có nút khi không truyền onRetry', () => {
    render(<ErrorBanner message="Chưa tải được." />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('PLAN-6/CMP-02 Button mặc định type=button, có biến thể và nhận disabled', () => {
    const { rerender } = render(<Button>Load more</Button>);
    const button = screen.getByRole('button', { name: 'Load more' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('data-variant')).toBe('secondary');
    rerender(<Button variant="primary" disabled>Load more</Button>);
    expect((screen.getByRole('button', { name: 'Load more' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Load more' }).getAttribute('data-variant')).toBe('primary');
  });
});

// PLAN-6/TK-31, SPEC-5/R-04 (SRC-149#L42, SRC-149#L53, SRC-149#L54): token bán kính, bóng nút chính, transition 150ms, accent không làm nền.
describe('kiểu thành phần dùng chung theo token 1.4 (PLAN-6/TK-31)', () => {
  const css = readFileSync(join(__dirname, 'ui.css'), 'utf8');
  const rule = (selector: string): string => {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) throw new Error(`thiếu luật ${selector}`);
    return css.slice(start, css.indexOf('}', start));
  };

  it('SPEC-5/AC-13 nút chính nền --primary có bóng lấy từ token --shadow-primary (giá trị sáng 0 3px 10px rgb(150 80 40 / 18%) nay nằm ở tokens.css, tắt ở chế độ Tối), nút dùng --radius-control và transition 150ms', () => {
    const primary = rule(".ui-button[data-variant='primary']");
    expect(primary).toMatch(/background:\s*var\(--primary\)/);
    // Viết lại (TK-41 đổi giá trị): chuỗi bóng sáng chuyển sang token để chế độ Tối (kể cả Theo hệ thống) đặt none ở tokens.css; test giữ nguyên yêu cầu bóng sáng đó qua token.
    expect(primary).toContain('box-shadow: var(--shadow-primary)');
    expect(readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8')).toContain('--shadow-primary: 0 3px 10px rgb(150 80 40 / 18%);');
    const base = rule('.ui-button');
    expect(base).toMatch(/border-radius:\s*var\(--radius-control\)/);
    expect(base).toContain('transition: background-color 150ms, box-shadow 150ms');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[^}]*\.ui-button[^}]*transition:\s*none/);
  });

  it('SPEC-5/AC-13 mục điều hướng có transition 150ms và cũng tắt khi bật giảm chuyển động (SRC-149#L56)', () => {
    const start = css.indexOf('\n.app-nav-item {') + 1;
    expect(start, 'thiếu luật .app-nav-item ở đầu dòng').toBeGreaterThan(0);
    expect(css.slice(start, css.indexOf('}', start))).toContain('transition: background-color 150ms, box-shadow 150ms');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.app-nav-item[^}]*\{[^}]*transition:\s*none/);
  });

  it('SPEC-6/AC-157 mục của hàng chọn view có hover nền --surface-muted, transition nền và bóng 150ms, tắt khi giảm chuyển động (SRC-149#L56, SRC-149#L57)', () => {
    const start = css.indexOf('\n.view-row a {') + 1;
    expect(start, 'thiếu luật .view-row a ở đầu dòng').toBeGreaterThan(0);
    expect(css.slice(start, css.indexOf('}', start))).toContain('transition: background-color 150ms, box-shadow 150ms');
    expect(rule('.view-row a:hover')).toMatch(/background:\s*var\(--surface-muted\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.view-row a[^}]*\{[^}]*transition:\s*none/);
  });

  it('SPEC-6/AC-157 khối giảm chuyển động của .app-nav-item và .view-row a nằm SAU luật gốc của chúng (cùng độ ưu tiên, luật sau thắng), nếu không transition vẫn chạy (SRC-149#L56)', () => {
    const media = css.search(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.app-nav-item,\s*\.view-row a\s*\{/);
    expect(media, 'thiếu khối giảm chuyển động chung cho .app-nav-item và .view-row a').toBeGreaterThan(0);
    for (const selector of ['.app-nav-item', '.view-row a']) expect(css.indexOf(`\n${selector} {`), selector).toBeLessThan(media);
  });

  // PLAN-6/TK-41 (SRC-158#L52-L53): nút chính dạng pill, nút phụ nền surface-muted bo 10.
  it('SPEC-5/AC-13 nút chính bo pill 999 và nút phụ nền --surface-muted bo --radius-control (10)', () => {
    expect(rule(".ui-button[data-variant='primary']")).toMatch(/border-radius:\s*var\(--radius-pill\)/);
    expect(rule('.ui-button')).toMatch(/background:\s*var\(--surface-muted\)/);
    expect(rule('.ui-button')).toMatch(/border-radius:\s*var\(--radius-control\)/);
  });

  it('SPEC-5/AC-13 nút phụ và mọi nền trong ui.css không dùng --accent làm nền; thẻ và banner dùng --radius-card', () => {
    expect(rule('.ui-button')).toMatch(/background:\s*var\(--surface-muted\)/);
    expect(css).not.toMatch(/background(-color)?:[^;]*var\(--accent\)/);
    expect(rule('.ui-error-banner')).toMatch(/border-radius:\s*var\(--radius-card\)/);
    expect(rule('.app-card,\n.thread-list-rows')).toMatch(/border-radius:\s*var\(--radius-card\)/);
  });
});

// PLAN-6/TK-44, SPEC-5/R-02, R-10 (SRC-158#L92, SRC-158#L94): banner lỗi danger-soft và vòng focus 4px lấy từ token, đổi giá trị ở chế độ Tối.
describe('banner lỗi và vòng focus theo token (PLAN-6/TK-44)', () => {
  const uiCss = readFileSync(join(__dirname, 'ui.css'), 'utf8');
  const composeCss = readFileSync(join(__dirname, '..', 'mail', 'compose.css'), 'utf8');
  const block = (css: string, selector: string): string => {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) throw new Error(`thiếu luật ${selector}`);
    return css.slice(start, css.indexOf('}', start));
  };

  it('SPEC-5/AC-171 .ui-error-banner dùng nền --danger-soft và chữ --danger-soft-text (Sáng #f9ebe8 / #8f2a1f, Tối #38221f / #e3aaa1) ở mọi nơi, không chỉ trong danh sách', () => {
    const banner = block(uiCss, '.ui-error-banner');
    expect(banner).toMatch(/background:\s*var\(--danger-soft\)/);
    expect(banner).toMatch(/color:\s*var\(--danger-soft-text\)/);
  });

  it('SPEC-5/AC-171 ô Tiêu đề khi focus: viền --primary kèm vòng 0 0 0 4px var(--focus-ring) (Tối rgb(185 121 90 / 40%))', () => {
    const focus = block(composeCss, ".compose-card input[type='text']:focus,\n.compose-card textarea:focus");
    expect(focus).toMatch(/border-color:\s*var\(--primary\)/);
    expect(focus).toMatch(/box-shadow:\s*0 0 0 4px var\(--focus-ring\)/);
  });
});
