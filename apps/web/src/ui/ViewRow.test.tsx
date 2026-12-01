import { cleanup, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewRow } from './ViewRow';

// jsdom không nạp CSS: kiểm luật của tệp CSS (e2e đo giá trị tính ra).
const uiCss = readFileSync(join(__dirname, 'ui.css'), 'utf8');
const rule = (selector: string): string => {
  const match = uiCss.match(new RegExp(`^${selector.replace(/[.[\]()*:'=]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'));
  if (match === null) throw new Error(`thiếu luật ${selector}`);
  return match[1]!;
};

const items = [
  { to: '/inbox', label: 'Inbox' },
  { to: '/mail/sent', label: 'Sent' },
  { to: '/mail/spam', label: 'Spam' },
];
const openAt = (path: string, row = <ViewRow label="Chọn danh sách" items={items} />) =>
  render(<RouterProvider router={createMemoryRouter([{ path: '*', element: row }], { initialEntries: [path] })} />);

describe('ViewRow', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('SPEC-5/AC-02 ViewRow là <nav> có tên, mỗi mục là liên kết theo đúng thứ tự; mục theo URL có aria-current="page"', () => {
    openAt('/mail/sent');
    const nav = screen.getByRole('navigation', { name: 'Chọn danh sách' });
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
      ['Inbox', '/inbox', null],
      ['Sent', '/mail/sent', 'page'],
      ['Spam', '/mail/spam', null],
    ]);
  });

  it('SPEC-5/AC-02 mục có `current` tường minh thắng URL (Drive chọn view bằng tham số truy vấn)', () => {
    openAt('/inbox', <ViewRow label="Drive" items={[{ to: '/drive?view=my', label: 'My Drive' }, { to: '/drive?view=starred', label: 'Starred', current: true }]} />);
    const links = within(screen.getByRole('navigation', { name: 'Drive' })).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
  });

  it('SPEC-5/AC-02 khi mở thì cuộn mục đang chọn vào tầm nhìn; hàng tự cuộn ngang trong chính nó, mục không xuống dòng, mục đang chọn nền accent-soft chữ accent-soft-text', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    openAt('/mail/spam');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole('link', { name: 'Spam' }));
    const row = rule('.view-row');
    expect(row).toMatch(/display:\s*flex/);
    expect(row).toMatch(/overflow-x:\s*auto/);
    expect(row).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule('.view-row a')).toMatch(/white-space:\s*nowrap/);
    expect(rule(".view-row a[aria-current='page']")).toMatch(/background:\s*var\(--accent-soft\)/);
    expect(rule(".view-row a[aria-current='page']")).toMatch(/color:\s*var\(--accent-soft-text\)/);
  });
});
