import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// PLAN-6/TK-01, SPEC-5/R-04, R-05: token hướng A (SRC-25), chỉ chế độ sáng, font Plus Jakarta Sans, tương phản chữ tối thiểu 4.5:1.
const srcDir = join(__dirname, '..');
const read = (path: string) => readFileSync(path, 'utf8');
const tokensCss = read(join(__dirname, 'tokens.css'));
const baseCss = read(join(__dirname, 'base.css'));
const indexHtml = read(join(__dirname, '..', '..', 'index.html'));

const token = (name: string): string => {
  const match = tokensCss.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  if (match === null) throw new Error(`thiếu token --${name}`);
  return match[1]!.toLowerCase();
};

const luminance = (hex: string): number => {
  const channel = (i: number) => {
    const value = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
};

const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });

describe('token hướng A (PLAN-6/TK-01)', () => {
  it('SPEC-5/AC-13 token nền, chữ và màu nhấn đúng hướng A', () => {
    expect(token('surface')).toBe('#ffffff');
    expect(token('text')).toBe('#2b2c2c');
    expect(token('accent')).toBe('#b8380f');
  });

  // PLAN-6/TK-19: bảng màu Hướng B theo SRC-62#L34-L46.
  it('SPEC-5/AC-13 token mới của bảng màu theo logo và tương phản chữ trên nền nút', () => {
    expect(token('page')).toBe('#f7f7f7');
    expect(token('primary')).toBe('#3f4040');
    expect(token('primary-hover')).toBe('#2b2c2c');
    expect(token('accent-hover')).toBe('#9a2f0c');
    expect(token('accent-soft')).toBe('#fff4ed');
    expect(token('accent-soft-text')).toBe('#9a3412');
    expect(token('danger-soft')).toBe('#fef2f2');
    expect(token('danger-soft-text')).toBe('#991b1b');
    expect(contrast('#ffffff', token('primary'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('accent-soft-text'), token('accent-soft'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('danger-soft-text'), token('danger-soft'))).toBeGreaterThanOrEqual(4.5);
  });

  // PLAN-6/TK-09: viền và nền nhạt theo SRC-39#L37, SRC-39#L44.
  it('SPEC-5/AC-20 token viền #e5e5e5 và nền nhạt #f0f0f0', () => {
    expect(token('border')).toBe('#e5e5e5');
    expect(token('surface-muted')).toBe('#f0f0f0');
  });

  it('SPEC-5/AC-13 font Plus Jakarta Sans tải từ Google Fonts, có phương án dự phòng system-ui, cỡ chữ thân 14px', () => {
    expect(indexHtml).toContain('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans');
    expect(indexHtml).toContain('display=swap');
    expect(tokensCss).toMatch(/--font:\s*'Plus Jakarta Sans',\s*system-ui/);
    expect(tokensCss).toMatch(/--font-size-body:\s*14px/);
    expect(baseCss).toMatch(/font-family:\s*var\(--font\)/);
    expect(baseCss).toMatch(/font-size:\s*var\(--font-size-body\)/);
  });

  it('SPEC-5/AC-65 chế độ tối theo hệ điều hành chỉ khai ở tokens.css (SRC-78), các tệp css khác dùng token', () => {
    expect(tokensCss).toMatch(/prefers-color-scheme:\s*dark/);
    for (const file of cssFiles(srcDir)) if (!file.endsWith('tokens.css')) expect(read(file)).not.toMatch(/prefers-color-scheme:\s*dark/);
  });

  it('SPEC-5/AC-14 chữ chính #2b2c2c và chữ phụ #5c5d5d trên nền #ffffff không thấp hơn 4.5:1', () => {
    expect(token('text')).toBe('#2b2c2c');
    expect(token('muted')).toBe('#5c5d5d');
    expect(contrast(token('text'), token('surface'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('muted'), token('surface'))).toBeGreaterThanOrEqual(4.5);
  });

  it('SPEC-5/AC-14 tỷ lệ tương phản tính đúng ở biên: #767676 trên trắng vừa đủ 4.5, #777777 thì dưới', () => {
    expect(contrast('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('SPEC-5/AC-18 mọi cặp chữ và nền khai trong token đạt 4.5:1 và #94a3b8 (2.56:1) không dùng làm chữ ở đâu cả', () => {
    expect(contrast('#94a3b8', '#ffffff')).toBeLessThan(4.5);
    const surface = token('surface');
    for (const name of ['text', 'muted', 'accent', 'danger']) {
      expect(contrast(token(name), surface), `--${name} trên nền`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast('#ffffff', token('accent'))).toBeGreaterThanOrEqual(4.5);
    for (const file of cssFiles(srcDir)) expect(read(file).toLowerCase()).not.toContain('#94a3b8');
  });
});

// PLAN-6/TK-31, SPEC-5/R-04 (SRC-149#L53, SRC-149#L54, SRC-149#L42): tám token bán kính và kích thước, dùng chung hai chế độ.
describe('token bán kính và kích thước 1.4 hướng A (PLAN-6/TK-31)', () => {
  const blocks = tokensCss.split(/\n(?=\S)/);
  const lightBlock = blocks.find((b) => b.startsWith(':root {'))!;
  const darkBlocks = blocks.filter((b) => b.includes("data-theme='dark'") || b.includes('prefers-color-scheme'));
  const value = (block: string, name: string) => block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim();
  const expected: Record<string, string> = {
    'radius-control': '6px',
    'radius-card': '8px',
    'radius-pill': '999px',
    'row-height-thread': '40px',
    'row-height-table': '44px',
    'shell-bar-height': '52px',
    'sidebar-width': '208px',
    'bottom-nav-height': '56px',
  };

  it('SPEC-5/AC-13 tám token mới đúng giá trị ở chế độ Sáng', () => {
    for (const [name, v] of Object.entries(expected)) expect(value(lightBlock, name), name).toBe(v);
    expect(value(lightBlock, 'radius')).toBe('var(--radius-card)');
  });

  it('SPEC-5/AC-13 tám token mới giữ nguyên ở chế độ Tối: khối Tối không khai lại', () => {
    expect(darkBlocks.length).toBeGreaterThanOrEqual(2);
    for (const block of darkBlocks) for (const name of [...Object.keys(expected), 'radius']) expect(value(block, name), name).toBeUndefined();
  });
});

// PLAN-6/TK-31, SPEC-5/R-04 và R-18 (SRC-149#L54), SPEC-6/AC-157: bóng nút chính là token, tắt ở chế độ Tối (cả chọn Tối lẫn Theo hệ thống trên máy tối).
describe('token --shadow-primary (PLAN-6/TK-31)', () => {
  const blocks = tokensCss.split(/\n(?=\S)/);
  const value = (block: string) => block.match(/--shadow-primary:\s*([^;]+);/)?.[1]?.trim();
  it('SPEC-5/AC-13 --shadow-primary: Sáng 0 1px 2px rgb(15 23 42 / 20%), none khi chọn Tối, none khi Theo hệ thống trên máy tối', () => {
    expect(value(blocks.find((b) => b.startsWith(':root {'))!)).toBe('0 1px 2px rgb(15 23 42 / 20%)');
    expect(value(blocks.find((b) => b.startsWith(":root[data-theme='dark'] {"))!)).toBe('none');
    expect(value(blocks.find((b) => b.startsWith('@media (prefers-color-scheme: dark)'))!)).toBe('none');
  });
});
