import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../../i18n/vi';
import { AccountsPage } from './AccountsPage';

const text = strings.admin.accounts;
const steps = text.steps;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const LAN5 = { id: 'a5', address: 'lan5@example.test', display_name: 'Lan 5', hub: { id: 'h1', address: 'hub1@example.test' }, role: 'alias', state: 'setup_incomplete' };
const LAN0 = { id: 'a0', address: 'lan0@example.test', display_name: 'Lan 0', hub: { id: 'h1', address: 'hub1@example.test' }, role: 'alias', state: 'enabled' };
const FAILED = [
  { step: 'group', status: 'done', error: null, first_call_at: null },
  { step: 'send-as', status: 'failed', error: 'quota exceeded', first_call_at: null },
];
const FIXED = [
  { step: 'group', status: 'done', error: null, first_call_at: null },
  { step: 'send-as', status: 'done', error: null, first_call_at: null },
];

describe('popup bước tạo alias (SPEC-6/R-15)', () => {
  const urls: string[] = [];
  let stepsAnswer: () => Response | Promise<Response>;
  let retryAnswer: () => Response | Promise<Response>;

  beforeEach(() => {
    urls.length = 0;
    stepsAnswer = () => json({ steps: FAILED });
    retryAnswer = () => json({ account_id: 'a5', state: 'enabled', steps: FIXED }, 202);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        if (url.endsWith('/steps')) return stepsAnswer();
        if (url.endsWith('/retry')) return retryAnswer();
        return json({ items: [LAN0, LAN5], total: 2 });
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const row = async (address: string) => (await screen.findByRole('button', { name: address })).closest('tr')!;
  const open = async () => {
    fireEvent.click(within(await row('lan5@example.test')).getByRole('button', { name: steps.open }));
    return screen.getByRole('dialog', { name: steps.title });
  };

  it('SPEC-6/AC-68 chỉ dòng setup incomplete có "Xem bước"; popup skeleton 5 dòng rồi "group" Xong, "send-as" Lỗi "quota exceeded"; có "Thử lại các bước" và "Đóng"', async () => {
    let release!: () => void;
    stepsAnswer = () => new Promise((resolve) => (release = () => resolve(json({ steps: FAILED }))));
    render(<AccountsPage />);
    expect(within(await row('lan0@example.test')).queryByRole('button', { name: steps.open })).toBeNull();
    const dialog = await open();
    expect(dialog.closest('.dialog-overlay')).not.toBeNull();
    expect(dialog.querySelectorAll('[data-skeleton-row]')).toHaveLength(5);
    await act(async () => release());
    const group = await within(dialog).findByRole('listitem', { name: 'group' });
    expect(group.textContent).toContain(steps.results.done);
    const sendAs = within(dialog).getByRole('listitem', { name: 'send-as' });
    expect(sendAs.textContent).toContain(steps.results.failed);
    expect(sendAs.textContent).toContain('quota exceeded');
    expect(within(dialog).getByRole('button', { name: steps.retry })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: strings.admin.common.close })).toBeTruthy();
  });

  it('SPEC-6/AC-69 thử lại 202: nút khóa khi chờ, popup tải lại và "send-as" Xong; 409 đang xử lý: giữ danh sách, dòng lỗi', async () => {
    render(<AccountsPage />);
    const dialog = await open();
    await within(dialog).findByRole('listitem', { name: 'send-as' });
    let release!: () => void;
    retryAnswer = () => new Promise((resolve) => (release = () => resolve(json({ account_id: 'a5', state: 'enabled', steps: FIXED }, 202))));
    stepsAnswer = () => json({ steps: FIXED });
    fireEvent.click(within(dialog).getByRole('button', { name: steps.retry }));
    expect((within(dialog).getByRole('button', { name: steps.retry }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => release());
    await vi.waitFor(() => expect(within(dialog).getByRole('listitem', { name: 'send-as' }).textContent).toContain(steps.results.done));

    retryAnswer = () => json({ code: 'PROCESSING', message: 'đang xử lý' }, 409);
    fireEvent.click(within(dialog).getByRole('button', { name: steps.retry }));
    expect(await within(dialog).findByText(steps.errors.processing)).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
  });

  it('SPEC-6/AC-70 tải lỗi: banner "Không tải được các bước. Hãy thử lại." có "Thử lại"; bấm thì danh sách bước', async () => {
    stepsAnswer = () => json({ code: 'INTERNAL_ERROR' }, 500);
    render(<AccountsPage />);
    const dialog = await open();
    expect(await within(dialog).findByText(steps.loadFailed)).toBeTruthy();
    stepsAnswer = () => json({ steps: FAILED });
    fireEvent.click(within(dialog).getByRole('button', { name: strings.admin.common.retry }));
    expect(await within(dialog).findByRole('listitem', { name: 'send-as' })).toBeTruthy();
    expect(within(dialog).queryByText(steps.loadFailed)).toBeNull();
  });

  it('SPEC-6/AC-121 năm lần từ chối hiện lần lượt năm dòng lỗi, danh sách giữ nguyên; "Đóng" thì danh sách tài khoản tải lại', async () => {
    render(<AccountsPage />);
    const dialog = await open();
    await within(dialog).findByRole('listitem', { name: 'send-as' });
    const answers: [Response, string][] = [
      [json({ code: 'ACCOUNT_NOT_SETUP_INCOMPLETE' }, 409), steps.errors.notSetupIncomplete],
      [json({ code: 'HUB_UNAVAILABLE' }, 409), steps.errors.hubFull],
      [json({ code: 'RESEND_HUB_CHANGE_REFUSED' }, 409), steps.errors.hubFull],
      [json({ code: 'NOT_FOUND' }, 404), steps.errors.notFound],
      [json({ code: 'INTERNAL_ERROR' }, 500), steps.errors.unexpected],
    ];
    for (const [answer, message] of answers) {
      retryAnswer = () => answer;
      fireEvent.click(within(dialog).getByRole('button', { name: steps.retry }));
      expect(await within(dialog).findByText(message)).toBeTruthy();
      expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
    }
    const lists = urls.filter((url) => url.startsWith('/api/admin/accounts')).length;
    fireEvent.click(within(dialog).getByRole('button', { name: strings.admin.common.close }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(urls.filter((url) => url.startsWith('/api/admin/accounts')).length).toBe(lists + 1));
  });
});
