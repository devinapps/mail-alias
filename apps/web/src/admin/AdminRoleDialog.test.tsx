import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../i18n/vi';
import { AdminRoleDialog } from './AdminRoleDialog';

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const accountId = '6f1c2d3e-0000-4000-8000-000000000002';
const text = strings.admin.adminRole;
const url = `/api/admin/accounts/${accountId}/admin-role`;

describe('hộp thoại cấp và thu hồi vai trò admin', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const onClose = vi.fn();
  const onChanged = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    onClose.mockReset();
    onChanged.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = (props: { action: 'grant' | 'revoke'; inUse?: boolean }) =>
    render(<AdminRoleDialog accountId={accountId} address="c@example.test" inUse={props.inUse ?? false} action={props.action} onClose={onClose} onChanged={onChanged} />);

  it('SPEC-1/AC-35 cấp cho alias đang dùng: hiện yêu cầu xác nhận và chưa gửi request đổi vai trò nào', () => {
    open({ action: 'grant', inUse: true });

    expect((screen.getByRole('dialog', { name: text.grantTitle })).textContent).toContain(text.confirmText);
    expect((screen.getByRole('button', { name: text.confirm })) as HTMLButtonElement).toHaveProperty("disabled", false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('SPEC-1/AC-36 admin xác nhận: gửi confirmed true, báo đã đổi và báo cho danh sách tải lại', async () => {
    fetchMock.mockResolvedValue(json({ changed: true }, 200));
    open({ action: 'grant', inUse: true });

    fireEvent.click(screen.getByRole('button', { name: text.confirm }));

    expect((await screen.findByRole('status')).textContent).toContain(text.done);
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'POST', body: JSON.stringify({ confirmed: true }) }));
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/AC-87 danh sách chưa biết đó là alias đang dùng nhưng máy chủ đòi xác nhận (409): hiện yêu cầu xác nhận, chưa báo đã đổi', async () => {
    fetchMock.mockResolvedValueOnce(json({ code: 'CONFIRMATION_REQUIRED', details: { confirmationRequired: true } }, 409));
    open({ action: 'grant', inUse: false });

    fireEvent.click(screen.getByRole('button', { name: text.grant }));

    expect((await screen.findByRole('button', { name: text.confirm })) as HTMLButtonElement).toHaveProperty("disabled", false);
    expect((screen.getByRole('dialog')).textContent).toContain(text.confirmText);
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'POST', body: JSON.stringify({}) }));
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('SPEC-1/R-17 cấp cho alias không dùng hộp thư không cần bước xác nhận: một lần bấm gửi thẳng', async () => {
    fetchMock.mockResolvedValue(json({ changed: true }, 200));
    open({ action: 'grant', inUse: false });

    expect(screen.queryByText(text.confirmText)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: text.grant }));

    expect((await screen.findByRole('status')).textContent).toContain(text.done);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/AC-85 thao tác không đổi gì (200 changed false): nói rõ vai trò không đổi, không nói phiên đã kết thúc', async () => {
    fetchMock.mockResolvedValue(json({ changed: false }, 200));
    open({ action: 'revoke' });

    fireEvent.click(screen.getByRole('button', { name: text.revoke }));

    const status = await screen.findByRole('status');
    expect((status).textContent).toContain(text.unchanged);
    expect((status).textContent).not.toContain(text.done);
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'DELETE' }));
  });

  it('SPEC-1/AC-86 thu hồi bị từ chối: admin cuối cùng, login chỉ admin, chính mình và tài khoản không còn mỗi loại một câu riêng', async () => {
    open({ action: 'revoke' });
    const cases: [number, string, string][] = [
      [409, 'LAST_ADMIN', text.errors.lastAdmin],
      [409, 'ADMIN_ONLY_LOGIN', text.errors.adminOnlyLogin],
      [403, 'FORBIDDEN', text.errors.forbidden],
      [404, 'NOT_FOUND', text.errors.notFound],
    ];
    for (const [status, code, sentence] of cases) {
      fetchMock.mockResolvedValueOnce(json({ code }, status));
      fireEvent.click(screen.getByRole('button', { name: text.revoke }));
      await waitFor(() => expect((screen.getByRole('alert')).textContent).toContain(sentence));
    }
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('SPEC-6/AC-67 thu hồi bị từ chối năm lần (LAST_ADMIN, ADMIN_ONLY_LOGIN, 403, 404, 500): popup vẫn mở, mỗi lần một dòng lỗi kiểu banner lỗi (#b91c1c)', async () => {
    open({ action: 'revoke' });
    const cases: [number, string, string][] = [
      [409, 'LAST_ADMIN', 'Không thu hồi được: đây là admin cuối cùng.'],
      [409, 'ADMIN_ONLY_LOGIN', 'Không thu hồi được: đây là login chỉ có vai trò admin, không có hộp thư.'],
      [403, 'FORBIDDEN', 'Không thực hiện được: không đổi vai trò của chính mình, và chỉ admin mới đổi được.'],
      [404, 'NOT_FOUND', 'Tài khoản không còn tồn tại.'],
      [500, 'INTERNAL', 'Không đổi được vai trò. Hãy thử lại.'],
    ];
    for (const [status, code, sentence] of cases) {
      fetchMock.mockResolvedValueOnce(json({ code }, status));
      fireEvent.click(screen.getByRole('button', { name: text.revoke }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(sentence));
      expect(screen.getByRole('alert').className).toContain('ui-error-banner');
      expect(screen.getByRole('dialog', { name: text.revokeTitle })).toBeTruthy();
    }
    expect(onClose).not.toHaveBeenCalled();
  });

  it('SPEC-6/AC-65 danh sách không biết alias đang dùng: 409 CONFIRMATION_REQUIRED, "Xác nhận cấp" gửi lại kèm xác nhận, hiện "Đã đổi vai trò…", tổng 2 lời gọi', async () => {
    fetchMock.mockResolvedValueOnce(json({ code: 'CONFIRMATION_REQUIRED' }, 409)).mockResolvedValueOnce(json({ changed: true }, 200));
    open({ action: 'grant' });
    fireEvent.click(screen.getByRole('button', { name: text.grant }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận cấp' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(url, expect.objectContaining({ body: JSON.stringify({ confirmed: true }) }));
    expect(screen.getByRole('button', { name: 'Đóng' })).toBeTruthy();
  });

  it('SPEC-1/R-17 hủy ở bước xác nhận đóng hộp thoại mà không gửi gì', () => {
    open({ action: 'grant', inUse: true });

    fireEvent.click(screen.getByRole('button', { name: text.cancel }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
