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
    expect(token('text')).toBe('#2f2a26');
    expect(token('accent')).toBe('#a84627');
  });

  // PLAN-6/TK-19: bảng màu Hướng B theo SRC-62#L34-L46.
  it('SPEC-5/AC-13 token mới của bảng màu theo logo và tương phản chữ trên nền nút', () => {
    expect(token('page')).toBe('#fbf7f2');
    expect(token('primary')).toBe('#bd5230');
    expect(token('primary-hover')).toBe('#a84627');
    expect(token('accent-hover')).toBe('#8f3b20');
    expect(token('accent-soft')).toBe('#fbeadf');
    expect(token('accent-soft-text')).toBe('#8a3b1c');
    expect(token('danger')).toBe('#b4483b');
    expect(token('danger-soft')).toBe('#f9ebe8');
    expect(token('danger-soft-text')).toBe('#8f2a1f');
    expect(contrast('#ffffff', token('primary'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('accent-soft-text'), token('accent-soft'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('danger-soft-text'), token('danger-soft'))).toBeGreaterThanOrEqual(4.5);
  });

  // PLAN-6/TK-09: viền và nền nhạt theo SRC-39#L37, SRC-39#L44.
  it('SPEC-5/AC-20 token viền #eadfd3 và nền nhạt #f6efe7', () => {
    expect(token('border')).toBe('#eadfd3');
    expect(token('surface-muted')).toBe('#f6efe7');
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

  it('SPEC-5/AC-14 chữ chính #2f2a26 và chữ phụ #6b625a trên nền #ffffff và nền trang #fbf7f2 không thấp hơn 4.5:1', () => {
    expect(token('text')).toBe('#2f2a26');
    expect(token('muted')).toBe('#6b625a');
    for (const bg of [token('surface'), token('page')]) {
      expect(contrast(token('text'), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('muted'), bg)).toBeGreaterThanOrEqual(4.5);
    }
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
    'radius-control': '10px',
    'radius-card': '16px',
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
  it('SPEC-5/AC-13 --shadow-primary (nút Soạn thư): Sáng 0 3px 10px rgb(150 80 40 / 18%), none khi chọn Tối, none khi Theo hệ thống trên máy tối', () => {
    expect(value(blocks.find((b) => b.startsWith(':root {'))!)).toBe('0 3px 10px rgb(150 80 40 / 18%)');
    expect(value(blocks.find((b) => b.startsWith(":root[data-theme='dark'] {"))!)).toBe('none');
    expect(value(blocks.find((b) => b.startsWith('@media (prefers-color-scheme: dark)'))!)).toBe('none');
  });
});

// PLAN-6/TK-41, SPEC-5/R-04, R-18 (SRC-158#L34-L56, SRC-158#L80-L94): bóng, vòng focus và bộ màu Chế độ tối của design system 1.5.
describe('token màu, bóng và chế độ tối 1.5 hướng B (PLAN-6/TK-41)', () => {
  const blocks = tokensCss.split(/\n(?=\S)/);
  const light = blocks.find((b) => b.startsWith(':root {'))!;
  const dataDark = blocks.find((b) => b.startsWith(":root[data-theme='dark'] {"))!;
  const mediaDark = blocks.find((b) => b.startsWith('@media (prefers-color-scheme: dark)'))!;
  const value = (block: string, name: string) => block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim();
  const darkExpected: Record<string, string> = {
    page: '#191614',
    surface: '#232019',
    'surface-muted': '#2c2822',
    text: '#f1ebe4',
    muted: '#b0a69b',
    border: '#3b352d',
    primary: '#b9795a',
    'primary-hover': '#c58767',
    'on-primary': '#1c120d',
    accent: '#dcb8a4',
    'accent-hover': '#e8c9b8',
    'accent-soft': '#33261f',
    'accent-soft-text': '#dcb8a4',
    danger: '#d9867b',
    'danger-soft': '#38221f',
    'danger-soft-text': '#e3aaa1',
    'focus-ring': 'rgb(185 121 90 / 40%)',
    'shadow-card': '0 2px 10px rgb(0 0 0 / 35%)',
    'shadow-popup': '0 14px 40px rgb(0 0 0 / 55%)',
    'shadow-primary': 'none',
  };

  it('SPEC-5/AC-13 bóng thẻ, bóng popup và vòng focus 4px ở chế độ Sáng', () => {
    expect(value(light, 'shadow-card')).toBe('0 2px 10px rgb(80 50 20 / 8%)');
    expect(value(light, 'shadow-popup')).toBe('0 14px 40px rgb(80 50 20 / 18%)');
    expect(value(light, 'focus-ring')).toBe('rgb(226 83 31 / 28%)');
  });

  it('SPEC-5/AC-13 tương phản chữ trắng trên nền nút chính và chữ trên accent-soft, danger-soft đạt 4.5:1', () => {
    expect(contrast('#ffffff', token('primary'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', token('primary-hover'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('accent'), token('page'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('accent'), token('surface-muted'))).toBeGreaterThanOrEqual(4.5);
  });

  it('SPEC-5/AC-65 chế độ Tối (chọn Tối và Theo hệ thống) dùng đúng bộ màu SRC-158: nền #191614, thẻ #232019, chữ #f1ebe4, nút chính #b9795a chữ #1c120d không bóng', () => {
    for (const block of [dataDark, mediaDark]) {
      for (const [name, v] of Object.entries(darkExpected)) expect(value(block, name), name).toBe(v);
    }
  });

  it('SPEC-5/AC-71 và AC-128 chữ thân đạt 4.5:1 trên nền tối, chữ nút chính tối đạt 4.5:1, accent tối #dcb8a4 cho chấm và chữ đậm thư chưa đọc', () => {
    const d = (name: string) => darkExpected[name]!;
    for (const bg of [d('surface'), d('page'), d('surface-muted')]) {
      expect(contrast(d('text'), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(d('muted'), bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(d('on-primary'), d('primary'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(d('on-primary'), d('primary-hover'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(d('accent'), d('surface'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(d('accent-soft-text'), d('accent-soft'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(d('danger-soft-text'), d('danger-soft'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(d('danger'), d('surface'))).toBeGreaterThanOrEqual(4.5);
  });

  it('SPEC-5/AC-13 bóng nút là token chỉ đổi giá trị: ba khối khai cùng bộ tên token màu', () => {
    const names = (b: string) => [...b.matchAll(/--([a-z-]+):/g)].map((m) => m[1]!).filter((n) => n in darkExpected).sort();
    expect(names(dataDark)).toEqual(names(mediaDark));
    expect(names(dataDark)).toEqual(Object.keys(darkExpected).sort());
  });
});
