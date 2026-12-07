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
const spec6 = join(here, '../../../../specs/spec/SPEC-6-giao-dien-quan-tri.md');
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

// PLAN-7/TK-12, SPEC-6/R-24: cặp VI → EN của mục 12 SPEC-6; ô nhiều chữ cách bằng "; " ghép từng cặp. Cặp có chỗ giữ (<…>, N, S/T) là hàm, test riêng.
const placeholder = /<|\bN\b|S\/T|N\/T/;
function spec6Pairs(): [string, string, string][] {
  const pairs: [string, string, string][] = [];
  for (const line of readFileSync(spec6, 'utf8').split('\n')) {
    const row = /^\| (UI-\d+) \| [^|]+ \| ([^|]+) \| ([^|]+) \|/.exec(line);
    if (!row) continue;
    // "; " trong một câu có chỗ giữ (UI-36: "…chạy lại; địa chỉ…") không tách: phần sau viết thường nối lại vào phần trước.
    const split = (cell: string) =>
      cell.split('; ').reduce<string[]>((parts, part) => {
        const last = parts.at(-1);
        if (last && placeholder.test(last) && part[0] !== part[0].toUpperCase()) parts[parts.length - 1] = `${last}; ${part}`;
        else parts.push(part);
        return parts;
      }, []);
    const [vis, ens] = [split(row[2]), split(row[3])];
    vis.forEach((text, i) => pairs.push([row[1], text, ens[i]]));
  }
  return pairs;
}

// Chữ theo ngữ cảnh mà AC chốt khác bảng chung.
const contextual: Record<string, string> = {
  'eventForm.title': 'Title', // SPEC-5/AC-69
  // PLAN-6/TK-32, RZ-24: nhãn nút sáng/tối ở thanh trên (SRC-149#L61 không nêu chữ); SRC-77 chưa có bản EN.
  'preferences.themeToggle': 'Light/dark mode',
  // PLAN-7/TK-11: chữ menu quản trị 3.0.0 theo mục 12 của SPEC-6 (UI-03..UI-07, UI-64).
  'admin.hubsLink': 'Hubs',
  'admin.upgradesLink': 'Alias upgrades',
  'admin.conversionsLink': 'Employee to alias',
  'admin.announcementsLink': 'Announcements',
  'admin.reconciliationLink': 'Reconciliation',
  // PLAN-7/TK-31: cột "Kết quả xem trước" của SPEC-6/R-19; mục 12 và SRC-77 chưa có bản EN.
  'admin.upgrades.columns.previewResult': 'Preview result',
  // PLAN-6/TK-38, RZ-19: tên icon tìm ở thanh trên dưới 768px (SRC-151#L39 không nêu chữ); SRC-77 chưa có bản EN.
  'nav.openSearch': 'Search',
  'nav.adminNoApps': "Admin accounts don't have mail, calendar or Drive.",
  // PLAN-6/TK-27, SPEC-5/R-20: nút "Mở" của thẻ tệp Google (SRC-88#L21); SRC-77 chưa có bản EN, "Open" ghi ở specs/review/SPEC-5-1.6.0.md.
  'conversation.open': 'Open',
  // PLAN-6/TK-39, SPEC-5/R-23 (ASM-11), R-15 (AC-164): chuỗi của khung đọc là đề xuất của Claude, SRC-77 chưa có bản dịch; AC-120 chốt "Loading message" và "Couldn't load this message.".
  'conversation.selectPrompt': 'Select a message to read',
  'conversation.loading': 'Loading message',
  'conversation.loadError': "Couldn't load this message.",
  'mailActions.moveToInbox': 'Move to Inbox',
  // PLAN-4/TK-73, SPEC-3/R-33..R-36: chữ của trang và khối chữ ký (SRC-144, SRC-146) chưa có trong SRC-77.
  'signature.title': 'Signature',
  'signature.editorLabel': 'Signature editor',
  'signature.placeholder': 'Add your name, phone number, company…',
  'signature.bold': 'Bold',
  'signature.italic': 'Italic',
  'signature.color': 'Text color',
  'signature.colorPicker': 'Choose text color',
  'signature.link': 'Link',
  'signature.linkPrompt': 'Link address (https://, mailto: or tel:)',
  'signature.insertLogo': 'Insert logo',
  'signature.logoInput': 'Logo file',
  'signature.logoHint': 'PNG or JPG logo, up to 200 KB',
  'signature.logoInvalid': 'The logo must be a PNG or JPG of at most 200 KB.',
  'signature.autoInsert': 'Insert signature automatically',
  'signature.save': 'Save',
  'signature.saved': 'Signature saved.',
  'signature.saveFailed': "Couldn't save the signature. Please try again.",
  'signature.tooLong': 'A signature can have at most 10,000 characters. Your previous signature was kept.',
  'signature.stripped': 'Some unsupported formatting was removed.',
  'signature.loading': 'Loading signature…',
  'signature.loadFailed': "Couldn't load the signature.",
  'signature.retry': 'Try again',
  'signature.backToCompose': 'Back to draft',
  'signature.previewLabel': 'Signature',
  'signature.edit': 'Edit',
  'signature.removeFromMessage': 'Remove from this message',
  'signature.insert': 'Insert signature',
  'signature.quoteLabel': 'Original message',
  // PLAN-9/TK-37, SPEC-8/R-25 1.0.0: chữ thẻ lời mời (SRC-95, SRC-97) chưa có trong SRC-77.
  'invitation.cancelled': 'This event was cancelled',
  'invitation.joinMeet': 'Join with Google Meet',
  'invitation.location': 'Location',
  'invitation.organizer': 'Organizer',
  'invitation.files': 'Attachments',
  // PLAN-9/TK-38, SPEC-8/R-25 2.0.0 (SRC-98): chưa có trong SRC-77.
  'invitation.showOriginal': 'Show original message',
  // PLAN-9/TK-39, SPEC-8/R-28 (SRC-100, SRC-101): chưa có trong SRC-77.
  'eventDetail.joinMeet': 'Join with Google Meet',
  'eventDetail.going': 'Going?',
  'eventDetail.waiting': 'awaiting',
  'invitation.hideOriginal': 'Hide original message',
  // PLAN-9/TK-41, SPEC-8/R-29 (SRC-102..SRC-105): chưa có trong SRC-77.
  'eventForm.addFile': 'Add file',
  'eventForm.uploadFile': 'Upload file',
  'eventForm.driveEmpty': 'Drive has no files yet',
  'eventForm.retryShare': 'Retry sharing',
  'eventForm.shareDone': 'Files shared',
  // Báo cáo kiểm thử 2026-11-09 (A7, UI1, UI5): chữ mới chưa có trong mục 12 và SRC-77.
  'admin.audit.actions.account_delete': 'Delete account',
  'admin.audit.actions.account_disable': 'Disable sign-in',
  'admin.audit.actions.account_enable': 'Enable sign-in',
  'admin.audit.actions.convert_to_alias': 'Employee to alias',
  'admin.audit.actions.create_admin': 'Create admin',
  'admin.audit.actions.create_alias': 'Create alias',
  'admin.audit.actions.delegation_health_check': 'Check delegation',
  'admin.audit.actions.delete_old_employee_account': 'Delete old employee account',
  'admin.audit.actions.hub_add': 'Add hub',
  'admin.audit.actions.hub_capacity': 'Change hub capacity',
  'admin.audit.actions.hub_disable': 'Disable hub',
  'admin.audit.actions.hub_enable': 'Enable hub',
  'admin.audit.actions.move_aliases': 'Move aliases',
  'admin.audit.actions.reconciliation_acknowledge': 'Acknowledge reconciliation',
  'admin.audit.actions.reconciliation_run': 'Run reconciliation',
  'admin.audit.actions.retire_hub': 'Retire hub',
  'admin.audit.actions.retry_alias': 'Retry alias setup',
  'admin.audit.actions.rollback_upgrade': 'Roll back upgrade',
  'admin.audit.actions.send_announcement': 'Send announcement',
  'admin.audit.actions.upgrade_plain_alias': 'Upgrade alias',
  'admin.hubs.delegation.checking': 'Checking delegation…',
  'admin.accounts.create.chooseHub': 'Choose hub…',
  'admin.conversions.chooseHub': 'Choose hub…',
};

describe('tệp ngôn ngữ', () => {
  it('SPEC-5/AC-64 vi.ts và en.ts có cùng khóa, cùng kiểu giá trị', () => {
    const shape = (value: unknown) => leaves(value).map(([path, leaf]) => `${path}:${typeof leaf}`);
    expect(shape(en)).toEqual(shape(vi));
  });

  it('SPEC-5/AC-64 chữ của en.ts khớp bản dịch SRC-77; chữ đã là tiếng Anh giữ nguyên', () => {
    const table = translations();
    // Chữ mục 12 không dấu ("Hub", "Scope") giữ luật cũ: chỉ cặp có chữ tiếng Việt vào bảng.
    for (const [, from, to] of spec6Pairs()) if (VI_CHAR.test(from)) table.set(from, (table.get(from) ?? new Set()).add(to));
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

describe('chữ quản trị 3.0.0', () => {
  it('SPEC-6/R-24 mọi chữ của mục 12 (UI-01..UI-64) có ở vi.ts, cùng khóa ở en.ts mang cột EN', () => {
    const viLeaves = leaves(vi);
    const english = new Map(leaves(en));
    const missing: string[] = [];
    for (const [code, text, to] of spec6Pairs()) {
      if (placeholder.test(text)) continue;
      const paths = viLeaves.filter(([, leaf]) => leaf === text).map(([path]) => path);
      if (!paths.some((path) => english.get(path) === to)) missing.push(`${code}: "${text}" → "${to}" (${paths.join(', ') || 'không có khóa'})`);
    }
    expect(missing).toEqual([]);
  });

  it('SPEC-6/R-24 chữ có tham số của mục 12 ở hai ngôn ngữ', () => {
    expect(vi.admin.hubs.delegation.summary(3, 4)).toBe('3/4 đạt');
    expect(en.admin.hubs.delegation.summary(3, 4)).toBe('3/4 passed');
    expect(vi.admin.hubs.disableConfirm('h@x.test')).toBe('Tắt hub h@x.test? Hub sẽ không nhận alias mới. Bật lại cần app vẫn mạo danh được hộp thư này.');
    expect(en.admin.hubs.disableConfirm('h@x.test')).toBe("Disable hub h@x.test? It won't take new aliases. Enabling it again needs the app to still be able to act as this mailbox.");
    expect([vi.admin.upgrades.columns, vi.admin.upgrades.failed, vi.admin.upgrades.cancel]).toEqual([{ address: 'Địa chỉ', previewResult: 'Kết quả xem trước' }, 'Lỗi', 'Hủy']);
    expect([en.admin.upgrades.columns, en.admin.upgrades.failed, en.admin.upgrades.cancel]).toEqual([{ address: 'Address', previewResult: 'Preview result' }, 'Failed', 'Cancel']);
    expect(vi.admin.upgrades.notReceiving(12)).toBe('Không nhận thư: 12 giây');
    expect(en.admin.upgrades.notReceiving(12)).toBe('Not receiving mail: 12 seconds');
    expect(vi.admin.upgrades.stopped('a@x.test')).toBe('Nâng cấp dừng ở a@x.test. Sửa lỗi rồi xem trước và chạy lại; địa chỉ đã nâng cấp sẽ được bỏ qua.');
    expect(en.admin.upgrades.stopped('a@x.test')).toBe('The upgrade stopped at a@x.test. Fix the problem, then preview and run again; upgraded addresses will be skipped.');
    expect(vi.admin.upgrades.rollbackConfirm('a@x.test')).toBe('Hoàn tác a@x.test về plain alias? Địa chỉ có thể không nhận thư trong lúc khôi phục.');
    expect(en.admin.upgrades.rollbackConfirm('a@x.test')).toBe("Roll back a@x.test to a plain alias? The address may not receive mail while it's being restored.");
    expect(vi.admin.conversions.stoppedAt('copy_mail')).toBe('Chuyển đổi dừng ở bước copy_mail.');
    expect(en.admin.conversions.stoppedAt('copy_mail')).toBe('The conversion stopped at step copy_mail.');
    expect(vi.admin.conversions.deleteOld.question('old@x.test', 'a@x.test')).toBe(
      'Xóa tài khoản old@x.test (trước đây là a@x.test)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.',
    );
    expect(en.admin.conversions.deleteOld.question('old@x.test', 'a@x.test')).toBe(
      'Delete account old@x.test (formerly a@x.test)? Drive files owned by this account will move to an admin or be deleted, depending on Workspace settings.',
    );
    expect(vi.admin.conversions.deleteOld.lostMessages(3)).toBe('3 thư không chép được sẽ mất cùng tài khoản này');
    expect(en.admin.conversions.deleteOld.lostMessages(3)).toBe("3 messages that couldn't be copied will be lost with this account");
    expect(vi.admin.announcements.prompt('Nghỉ lễ', 12)).toBe('Gửi Nghỉ lễ tới 12 alias?');
    expect(en.admin.announcements.prompt('Holiday', 12)).toBe('Send Holiday to 12 aliases?');
    expect(vi.admin.announcements.progress(3, 12)).toBe('Đang gửi… Đã gửi 3/12');
    expect(en.admin.announcements.progress(3, 12)).toBe('Sending… 3/12 sent');
    expect(vi.admin.announcements.result(11, 12)).toBe('Đã gửi 11/12 alias.');
    expect(en.admin.announcements.result(11, 12)).toBe('Sent to 11/12 aliases.');
    expect(vi.admin.reconciliation.ranAt('08/11/2026 10:00')).toBe('Chạy lúc 08/11/2026 10:00');
    expect(en.admin.reconciliation.ranAt('08/11/2026 10:00')).toBe('Ran 08/11/2026 10:00');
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
