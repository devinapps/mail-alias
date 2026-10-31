import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../i18n/vi';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const accountId = '6f1c2d3e-0000-4000-8000-000000000001';
const text = strings.admin.temporaryPassword;

describe('hộp thoại đặt mật khẩu tạm', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const onClose = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    onClose.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const submit = async (password: string) => {
    render(<TemporaryPasswordDialog accountId={accountId} address="an@example.test" onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(text.label), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: text.submit }));
  };

  it('SPEC-1/AC-58 mật khẩu tạm "temp1234" bị từ chối: hiện từng luật bị vi phạm, đúng hai luật máy chủ trả, và không báo thành công', async () => {
    fetchMock.mockResolvedValue(json({ code: 'PASSWORD_POLICY', details: { violations: ['missing_uppercase', 'missing_special'] } }, 400));

    await submit('temp1234');

    const alert = await screen.findByRole('alert');
    const listed = within(alert).getAllByRole('listitem').map((item) => item.textContent);
    expect(listed).toEqual([strings.changePassword.rules.missing_uppercase, strings.changePassword.rules.missing_special]);
    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(`/api/admin/accounts/${accountId}/temporary-password`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ temporaryPassword: 'temp1234' }) }));
  });

  it('SPEC-1/R-14 đặt thành công (204): báo đã đặt, xóa ô nhập để mật khẩu không nằm lại trên màn hình', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await submit('Temp#12345');

    expect((await screen.findByRole('status')).textContent).toContain(text.done);
    expect((screen.getByLabelText(text.label) as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-1/R-14 đích là chính mình (403) và đích không còn (404) hiện câu riêng, không hiện luật mật khẩu', async () => {
    fetchMock.mockResolvedValueOnce(json({ code: 'FORBIDDEN' }, 403));
    await submit('Temp#12345');
    expect((await screen.findByRole('alert')).textContent).toContain(text.errors.forbidden);

    fetchMock.mockResolvedValueOnce(json({ code: 'NOT_FOUND' }, 404));
    fireEvent.click(screen.getByRole('button', { name: text.submit }));
    await waitFor(() => expect((screen.getByRole('alert')).textContent).toContain(text.errors.notFound));
  });

  it('SPEC-1/R-14 lỗi mạng hay 500 hiện câu chung và nút đóng gọi onClose', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await submit('Temp#12345');

    expect((await screen.findByRole('alert')).textContent).toContain(text.errors.unexpected);
    fireEvent.click(screen.getByRole('button', { name: text.close }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/AC-58 máy chủ từ chối theo chính sách nhưng trả mã luật web chưa biết: vẫn nói là chưa đạt chính sách, không nói lỗi chung', async () => {
    fetchMock.mockResolvedValue(json({ code: 'PASSWORD_POLICY', details: { violations: ['rule_from_the_future'] } }, 400));

    await submit('temp1234');

    expect((await screen.findByRole('alert')).textContent).toContain(text.errors.policyGeneric);
  });
});
