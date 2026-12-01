import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { preferencesStore } from '../ui/preferences';
import { AccountMenu } from './AccountMenu';

// PLAN-6/TK-24, SPEC-5/R-09, R-18: menu tài khoản có hai nhóm "Ngôn ngữ" và "Giao diện" phía trên "Đăng xuất".
const openMenu = () => {
  render(
    <MemoryRouter>
      <AccountMenu displayName="Nguyen An" logoutPending={false} onLogout={() => undefined} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Nguyen An/ }));
  return screen.getByRole('menu');
};
const group = (menu: HTMLElement, name: string) => within(menu).getByRole('group', { name });
const checked = (container: HTMLElement) =>
  within(container)
    .getAllByRole('menuitemradio')
    .filter((item) => item.getAttribute('aria-checked') === 'true')
    .map((item) => item.textContent);

describe('nút tài khoản', () => {
  afterEach(cleanup);

  it('SPEC-5/AC-134 avatar nằm trong nút tài khoản trước tên: chữ cái đầu của tên, tên rỗng thì của email, rồi tên và "▾"', () => {
    for (const [displayName, address, letter] of [['nguyen an', 'an@example.test', 'N'], ['Đặng', 'dang@example.test', 'Đ'], ['', 'binh@example.test', 'B'], ['###', 'chi@example.test', 'C']] as const) {
      render(
        <MemoryRouter>
          <AccountMenu displayName={displayName} email={address} logoutPending={false} onLogout={() => undefined} />
        </MemoryRouter>,
      );
      const trigger = document.querySelector('[data-session-part="menu"]')!;
      expect(Array.from(trigger.children).map((child) => child.textContent)).toEqual([letter, displayName, '▾']);
      expect(trigger.firstElementChild!.querySelector('img, svg')).toBeNull();
      cleanup();
    }
  });
});

describe('menu tài khoản: ngôn ngữ và giao diện', () => {
  beforeEach(() => {
    localStorage.clear();
    preferencesStore.reset();
  });
  afterEach(cleanup);

  it('SPEC-5/AC-61 chưa lưu gì: nhóm "Ngôn ngữ" Tiếng Việt (đang chọn), English; nhóm "Giao diện" Sáng, Tối, Theo hệ thống (đang chọn)', () => {
    const menu = openMenu();
    const lang = group(menu, 'Ngôn ngữ');
    const theme = group(menu, 'Giao diện');
    expect(within(lang).getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['✓Tiếng Việt', 'English']);
    expect(checked(lang)).toEqual(['✓Tiếng Việt']);
    expect(within(theme).getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['Sáng', 'Tối', '✓Theo hệ thống']);
    expect(checked(theme)).toEqual(['✓Theo hệ thống']);
  });

  it('SPEC-5/AC-45 thứ tự: Đổi mật khẩu, Lịch sử bảo mật, hai nhóm Ngôn ngữ và Giao diện, rồi Đăng xuất', () => {
    const menu = openMenu();
    const order = Array.from(menu.children).map((child) => child.getAttribute('aria-label') ?? child.textContent);
    expect(order).toEqual(['Đổi mật khẩu', 'Lịch sử bảo mật', 'Ngôn ngữ', 'Giao diện', 'Đăng xuất']);
  });

  it('SPEC-5/AC-77 chọn English rồi Tiếng Việt: lang của trang en rồi vi, dấu chọn đi theo', () => {
    fireEvent.click(within(group(openMenu(), 'Ngôn ngữ')).getByRole('menuitemradio', { name: /English/ }));
    expect(document.documentElement.lang).toBe('en');
    cleanup();
    expect(checked(group(openMenu(), 'Language'))).toEqual(['✓English']);
    cleanup();
    fireEvent.click(within(group(openMenu(), 'Language')).getByRole('menuitemradio', { name: /Tiếng Việt/ }));
    expect(document.documentElement.lang).toBe('vi');
  });

  it('SPEC-5/AC-66 chọn Sáng rồi Theo hệ thống: data-theme light rồi bỏ, không tải lại', () => {
    fireEvent.click(within(group(openMenu(), 'Giao diện')).getByRole('menuitemradio', { name: /Sáng/ }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    cleanup();
    fireEvent.click(within(group(openMenu(), 'Giao diện')).getByRole('menuitemradio', { name: /Theo hệ thống/ }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});
