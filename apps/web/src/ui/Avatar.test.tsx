import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar } from './Avatar';

// jsdom không nạp CSS: màu của avatar kiểm qua luật `.avatar` và token (e2e đo giá trị tính ra).
const uiCss = readFileSync(join(__dirname, 'ui.css'), 'utf8');
const tokensCss = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
const letterOf = (name: string, email: string) => {
  const { container } = render(<Avatar name={name} email={email} />);
  const avatar = container.firstElementChild as HTMLElement;
  const letter = avatar.textContent;
  cleanup();
  return letter;
};

describe('Avatar', () => {
  afterEach(cleanup);

  it('SPEC-5/AC-134 chữ viết hoa: "nguyen an" là N, "Đặng" là Đ, tên rỗng và email binh@ là B, "###" và email chi@ là C; không ảnh hay icon; nền primary #bd5230 chữ trắng', () => {
    expect(letterOf('nguyen an', 'an@example.test')).toBe('N');
    expect(letterOf('Đặng', 'dang@example.test')).toBe('Đ');
    expect(letterOf('', 'binh@example.test')).toBe('B');
    expect(letterOf('###', 'chi@example.test')).toBe('C');
    const { container } = render(<Avatar name="Nguyen An" email="an@example.test" />);
    const avatar = container.firstElementChild!;
    expect(avatar.getAttribute('aria-hidden')).toBe('true');
    expect(avatar.querySelector('img, svg')).toBeNull();
    const css = uiCss.match(/^\.avatar\s*\{([^}]*)\}/m)?.[1] ?? '';
    expect(css).toMatch(/background:\s*var\(--primary\)/);
    expect(css).toMatch(/color:\s*var\(--on-primary\)/);
    expect(tokensCss).toMatch(/:root\s*\{[^}]*--primary:\s*#bd5230/);
    expect(tokensCss).toMatch(/--on-primary:\s*#1c120d/);
  });

  it('SPEC-5/AC-134 dấu kết hợp đi cùng chữ cái tính một ký tự (R-09): tên NFD "A\\u0301nh" và NFC "\\u00c1nh" đều ra đúng "Á" (một ký tự), không phải "A"', () => {
    const nfd = letterOf('Ánh', 'anh@example.test');
    expect(nfd).toBe('Á');
    expect(nfd).toHaveLength(1);
    expect(letterOf('Ánh', 'anh@example.test')).toBe('Á');
  });

  it('SPEC-5/AC-145chế độ Tối: nền avatar #b9795a (token primary của chế độ tối), chữ #1c120d; "nguyen an" là N, "###" với email 1a@ là A (bỏ số), "123" với email 123@ là ?', () => {
    expect(letterOf('nguyen an', 'an@example.test')).toBe('N');
    expect(letterOf('###', '1a@example.test')).toBe('A');
    expect(letterOf('123', '123@example.test')).toBe('?');
    expect(tokensCss).toMatch(/:root\[data-theme='dark'\]\s*\{[^}]*--primary:\s*#b9795a/);
    expect(tokensCss).toMatch(/:root\[data-theme='dark'\]\s*\{[^}]*--on-primary:\s*#1c120d/);
  });
});
