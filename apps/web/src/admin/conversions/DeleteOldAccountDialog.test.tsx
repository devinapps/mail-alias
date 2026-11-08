import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../../i18n/vi';
import { DeleteOldAccountDialog } from './DeleteOldAccountDialog';

// PLAN-7/TK-25, SPEC-6/R-21: hộp thoại "Xóa tài khoản cũ" hiện nguyên văn chữ server trả ở lời gọi chưa kèm xác nhận.
const text = strings.admin.conversions.deleteOld;
const respond = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const question = 'Xóa tài khoản nv1.old-20261108@example.test (trước đây là nv1@example.test)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.';
const textOnly = (confirm_text: string) => respond(400, { code: 'BAD_REQUEST', details: { confirm_text, confirm_button: 'Xóa' } });

describe('hộp thoại Xóa tài khoản cũ (PLAN-7/TK-25)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const bodies: Record<string, unknown>[] = [];
  let answer: (body: Record<string, unknown>) => Response;

  beforeEach(() => {
    bodies.length = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      expect(new URL(String(input), 'http://web.test').pathname).toBe('/api/admin/conversions/j1/delete-old-account');
      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
      bodies.push(body);
      return answer(body);
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = (onClose = vi.fn(), onDeleted = vi.fn()) => {
    render(<DeleteOldAccountDialog jobId="j1" onClose={onClose} onDeleted={onDeleted} />);
    return { onClose, onDeleted };
  };
  const confirmed = () => bodies.filter((body) => body.confirm_file_ownership_warning === true);

  it('SPEC-6/AC-91 hiện nguyên văn câu, "2 thư…", "lịch và file chưa chép", "Xóa" và "Hủy"; "Hủy" thì 0 lời gọi kèm xác nhận; "Xóa" thì đúng 1 lời gọi kèm xác nhận', async () => {
    const lines = [question, '2 thư không chép được sẽ mất cùng tài khoản này', 'lịch và file chưa chép'];
    answer = (body) => (body.confirm_file_ownership_warning === true ? respond(200, {}) : textOnly(lines.join('\n')));
    const first = open();
    for (const line of lines) expect(await screen.findByText(line)).toBeTruthy();
    expect(bodies).toEqual([{}]);
    expect(screen.getByRole('button', { name: text.confirm })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: text.cancel }));
    expect(first.onClose).toHaveBeenCalledTimes(1);
    expect(confirmed()).toHaveLength(0);
    cleanup();

    const second = open();
    await screen.findByText(question);
    fireEvent.click(screen.getByRole('button', { name: text.confirm }));
    await vi.waitFor(() => expect(second.onDeleted).toHaveBeenCalledTimes(1));
    expect(confirmed()).toEqual([{ confirm_file_ownership_warning: true }]);
  });

  it('SPEC-6/AC-92 0 thư bị bỏ: không có dòng "thư không chép được"; 409 CONVERT_OLD_ACCOUNT_NOT_SAFE thì hộp thoại vẫn mở với dòng lỗi', async () => {
    answer = (body) => (body.confirm_file_ownership_warning === true ? respond(409, { code: 'CONVERT_OLD_ACCOUNT_NOT_SAFE' }) : textOnly(question));
    const { onClose, onDeleted } = open();
    await screen.findByText(question);
    expect(screen.queryByText(/thư không chép được/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: text.confirm }));
    const error = await screen.findByText(text.notSafe);
    expect(error.className).toContain('conversions-error');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
