import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccountMenu } from '../auth/AccountMenu';
import { validateFileSize } from '../limits/validate-file-size';
import { formatMailTime } from '../mail/time-format';
import { preferencesStore } from '../ui/preferences';
import { strings as en } from './en';
import { currentStrings } from './index';
import { strings as vi } from './vi';

// PLAN-6/TK-25, SPEC-5/R-18: bản tiếng Anh dùng bản dịch đã duyệt SRC-77; vi.ts và en.ts cùng khóa.
const here = __dirname;
const srcDir = join(here, '..');
const specsDir = join(here, '../../../../specs/src');
const VI_CHAR = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]/;

const leaves = (value: unknown, path = ''): [string, unknown][] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key))
    : [[path, value]];

// Bảng Việt → Anh của SRC-77; chú thích cuối ô "(…)" bỏ đi; ô liệt kê nhiều chữ cách bằng ", " (tên thứ, nhãn loại tệp) tách từng cặp.
function translations(): Map<string, Set<string>> {
  const file = readdirSync(specsDir).find((name) => name.startsWith('SRC-77-'))!;
  const table = new Map<string, Set<string>>();
  const add = (from: string, to: string) => table.set(from, (table.get(from) ?? new Set()).add(to));
  for (const line of readFileSync(join(specsDir, file), 'utf8').split('\n')) {
    const row = /^\| (.+?) \| (.+?) \|$/.exec(line);
    // Bỏ dòng tiêu đề và dòng kẻ của bảng.
    if (!row || (row[1] === 'Tiếng Việt' && row[2] === 'English') || row[1] === '---') continue;
    const [from, to] = [row[1], row[2]];
    add(from, to);
    const bare = from.replace(/ \([^)]*\)$/, '');
    if (bare !== from && !table.has(bare)) add(bare, to);
    const [parts, toParts] = [bare.split(', '), to.split(', ')];
    if (parts.length > 1 && parts.length === toParts.length && parts.every((part) => part.split(' ').length <= 3)) parts.forEach((part, i) => add(part, toParts[i]));
  }
  return table;
}

// Chữ theo ngữ cảnh mà AC chốt khác bảng chung.
const contextual: Record<string, string> = {
  'eventForm.title': 'Title', // SPEC-5/AC-69
  // PLAN-7/TK-11: chữ menu quản trị 3.0.0 theo mục 12 của SPEC-6 (UI-03..UI-07, UI-64).
  'admin.hubsLink': 'Hubs',
  'admin.upgradesLink': 'Alias upgrades',
  'admin.conversionsLink': 'Employee to alias',
  'admin.announcementsLink': 'Announcements',
  'admin.reconciliationLink': 'Reconciliation',
  'nav.adminNoApps': "Admin accounts don't have mail, calendar or Drive.",
};

describe('tệp ngôn ngữ', () => {
  it('SPEC-5/AC-64 vi.ts và en.ts có cùng khóa, cùng kiểu giá trị', () => {
    const shape = (value: unknown) => leaves(value).map(([path, leaf]) => `${path}:${typeof leaf}`);
    expect(shape(en)).toEqual(shape(vi));
  });

  it('SPEC-5/AC-64 chữ của en.ts khớp bản dịch SRC-77; chữ đã là tiếng Anh giữ nguyên', () => {
    const table = translations();
    const english = new Map(leaves(en));
    const wrong: string[] = [];
    for (const [path, text] of leaves(vi)) {
      if (typeof text !== 'string' || path.startsWith('calendar.weekdaysShort')) continue;
      const got = english.get(path);
      // Chữ không có trong bảng và không có dấu tiếng Việt là chữ đã là tiếng Anh (hay ký hiệu): giữ nguyên.
      const allowed = path in contextual ? new Set([contextual[path]]) : (table.get(text) ?? (VI_CHAR.test(text) ? undefined : new Set([text])));
      if (!allowed?.has(got as string)) wrong.push(`${path}: "${text}" → "${String(got)}" (SRC-77: ${allowed ? [...allowed].join(' | ') : 'không có'})`);
    }
    expect(wrong).toEqual([]);
    expect(en.calendar.weekdaysShort).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });

  it('SPEC-5/AC-64 chuỗi có tham số theo SRC-77, số ít khi là 1 và số nhiều khi khác 1', () => {
    expect(en.login.errors.tooManyAttempts(15)).toBe('Too many attempts, try again in 15 minutes');
    expect(en.login.errors.tooManyAttempts(1)).toBe('Too many attempts, try again in 1 minute');
    expect(en.login.errors.mailboxUnavailable('R1')).toBe('Your mailbox is temporarily unavailable and the operations team has been notified. Reference: R1');
    expect(en.admin.accounts.page(2, 5)).toBe('Page 2 (5 accounts)');
    expect(en.admin.accounts.page(1, 1)).toBe('Page 1 (1 account)');
    expect(en.admin.accounts.dialog.question('a@x.test')).toBe("Delete a@x.test? This removes the alias from Google and can't be undone.");
    expect(en.eventActions.cancelQuestion(3, 'a@x.test')).toBe('A cancellation will be sent to 3 guests from a@x.test.');
    expect(en.eventActions.cancelQuestion(1, 'a@x.test')).toBe('A cancellation will be sent to 1 guest from a@x.test.');
    expect(en.drive.confirm.trashText(2)).toBe('Move 2 items to Trash? You can restore them from Trash.');
    expect(en.drive.confirm.deleteText(1)).toBe("Delete 1 item forever? This can't be undone.");
    expect(en.drive.restoredToRoot(3)).toBe('3 items were restored to My Drive because their folder no longer exists.');
    expect(en.drive.failed.move(1, 4)).toBe("1 of 4 couldn't be moved");
    expect(en.drive.selectedCount(2)).toBe('2 selected');
    expect(en.driveUpload.summary(1, 3)).toBe('1 of 3 uploads failed');
    expect(en.driveUpload.summary(1, 1)).toBe('1 of 1 upload failed');
    expect(en.conversation.attachmentsTitle(2)).toBe('Attachments (2)');
    expect(en.mailSearch.resultsFor('báo cáo')).toBe('Results for "báo cáo"');
    expect(en.calendar.monthTitle(11, 2026)).toBe('November 2026');
    expect(vi.calendar.monthTitle(11, 2026)).toBe('Tháng 11/2026');
    expect(en.eventForm.sentFrom('a@x.test')).toBe('Invitations will be sent from a@x.test');
    expect(en.admin.accounts.create.result('enabled')).toBe('Alias created. Status: enabled.');
    expect(en.logout.failedStatus(500)).toBe('Sign-out failed (500)');
  });

  it('SPEC-5/AC-64 không còn chữ tiếng Việt viết thẳng trong mã giao diện (trừ vi.ts, test và lỗi nội bộ cho lập trình viên)', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
      });
    const found: string[] = [];
    for (const path of files(srcDir)) {
      if (path.endsWith(join('i18n', 'vi.ts'))) continue;
      readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .forEach((line, index) => {
          // SRC-77: tên "Tiếng Việt" giữ nguyên ở cả hai ngôn ngữ.
          const code = line.replace(/(^|\s)\/\/.*$/, '').replace(/'Tiếng Việt'/g, '');
          // SRC-77: thông báo lỗi nội bộ (new Error, super của lớp lỗi) không hiện như chữ giao diện.
          if (/new Error\(|super\(/.test(code)) return;
          if (VI_CHAR.test(code)) found.push(`${path.slice(srcDir.length)}:${index + 1}: ${code.trim()}`);
        });
    }
    expect(found).toEqual([]);
  });
});

describe('đổi ngôn ngữ', () => {
  beforeEach(() => {
    localStorage.clear();
    preferencesStore.reset();
  });
  afterEach(cleanup);

  it('SPEC-5/AC-78 chọn English: menu đổi ngay, nhóm "Language" có "Tiếng Việt", "English"; nhóm "Theme" có "Light", "Dark", "System"', () => {
    render(createElement(MemoryRouter, null, createElement(AccountMenu, { displayName: 'Nguyen An', logoutPending: false, onLogout: () => undefined })));
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: /Nguyen An/ }));
      return screen.getByRole('menu');
    };
    let menu = open();
    expect(within(menu).getByRole('group', { name: 'Ngôn ngữ' })).toBeTruthy();
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'English' }));
    expect(currentStrings()).toBe(en);
    menu = open();
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Change password', 'Security history', 'Sign out']);
    expect(within(within(menu).getByRole('group', { name: 'Language' })).getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['Tiếng Việt', '✓English']);
    expect(within(within(menu).getByRole('group', { name: 'Theme' })).getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['Light', 'Dark', '✓System']);
  });

  it('SPEC-5/AC-64 nhãn thời gian bằng tiếng Anh, ngày giữ dd/mm', () => {
    const now = new Date('2026-11-07T10:00:00Z');
    const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    preferencesStore.set({ lang: 'en' });
    expect(formatMailTime(at(0), now, 'Asia/Ho_Chi_Minh')).toBe('just now');
    expect(formatMailTime(at(5), now, 'Asia/Ho_Chi_Minh')).toBe('5 min ago');
    expect(formatMailTime(at(180), now, 'Asia/Ho_Chi_Minh')).toBe('3h ago');
    expect(formatMailTime('2026-11-01T02:00:00Z', now, 'Asia/Ho_Chi_Minh')).toBe('01/11');
    expect(validateFileSize(30 * 1_048_576, 20 * 1_048_576)).toEqual({ ok: false, message: 'File exceeds the 20 MB limit.' });
    preferencesStore.set({ lang: 'vi' });
    expect(formatMailTime(at(5), now, 'Asia/Ho_Chi_Minh')).toBe('5 phút trước');
  });
});
