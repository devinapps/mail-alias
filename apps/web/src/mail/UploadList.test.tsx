import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UploadItem } from './compose-state';
import { composeStrings } from './compose-state';
import { UploadList } from './UploadList';

const item = (over: Partial<UploadItem>): UploadItem => ({ key: 'k1', file: new File(['x'], 'a.pdf'), name: 'a.pdf', size: 2048, offset: 0, status: 'uploading', ...over });

describe('danh sách tệp đang tải', () => {
  afterEach(cleanup);

  it('SPEC-3/AC-42: hiện tên, kích thước, tiến độ và nút gỡ', () => {
    const onRemove = vi.fn();
    render(<UploadList items={[item({ offset: 1024 })]} onRemove={onRemove} onResume={vi.fn()} />);
    expect(screen.getByText('a.pdf, 2 KB')).toBeTruthy();
    expect(screen.getByText('Đang tải lên 50%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: composeStrings.uploads.remove.replace('{name}', 'a.pdf') }));
    expect(onRemove).toHaveBeenCalledWith('k1');
  });

  it('SPEC-3/AC-42: tệp lỗi hiện thông báo và nút tiếp tục tải; tệp xong hiện "Đã tải xong"', () => {
    const onResume = vi.fn();
    render(<UploadList items={[item({ status: 'failed', error: 'Lỗi X', offset: 5 }), item({ key: 'k2', name: 'b.pdf', status: 'done' })]} onRemove={vi.fn()} onResume={onResume} />);
    expect(screen.getByText('Lỗi X')).toBeTruthy();
    expect(screen.getByText(composeStrings.uploads.done)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: composeStrings.uploads.resume.replace('{name}', 'a.pdf') }));
    expect(onResume).toHaveBeenCalledWith('k1');
  });
});
