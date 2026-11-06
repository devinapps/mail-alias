import { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import { type Crumb, DriveApiError, fetchItems } from './api';

// PLAN-10/TK-14: chữ tự chọn chờ owner xác nhận khi duyệt giao diện.
export const moveStrings = {
  title: 'Move to',
  confirm: 'Move here',
  cancel: 'Hủy',
  loading: 'Đang tải…',
  empty: 'Không có thư mục con.',
  loadError: 'Chưa tải được danh sách thư mục.',
};

interface MovePickerProps {
  // Thư mục đang được di chuyển: không chọn được làm đích (SPEC-9/R-19).
  movingIds: string[];
  onCancel: () => void;
  onConfirm: (folderId: string) => void;
}

type PickerState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; folders: Crumb[]; path: Crumb[] };

// SPEC-9/R-19, AC-62, DSN-3/RZ-19: chỉ thư mục của alias (API-01 view=folder), bắt đầu ở My Drive; bấm để chọn thư mục, double-click để vào; Move here dùng thư mục đã chọn, chưa chọn thì thư mục đang mở.
export function MovePicker({ movingIds, onCancel, onConfirm }: MovePickerProps) {
  const [folder, setFolder] = useState<string>();
  const [picked, setPicked] = useState<string>();
  const [state, setState] = useState<PickerState>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    setPicked(undefined);
    fetchItems({ view: 'folder', folder }).then(
      (page) => {
        if (live)
          setState({
            status: 'ready',
            folders: page.items.filter((item) => item.kind === 'folder').map(({ id, name }) => ({ id, name })),
            path: page.breadcrumb,
          });
      },
      (error: unknown) => {
        if (live) setState({ status: 'error', message: (error instanceof DriveApiError && error.text) || moveStrings.loadError });
      },
    );
    return () => {
      live = false;
    };
  }, [folder]);

  const target = picked ?? (state.status === 'ready' ? state.path[state.path.length - 1]?.id : undefined);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="drive-move-title" className="drive-dialog" style={{ position: 'fixed' }}>
      <h2 id="drive-move-title">{moveStrings.title}</h2>
      {state.status === 'loading' && <p>{moveStrings.loading}</p>}
      {state.status === 'error' && <p role="alert">{state.message}</p>}
      {state.status === 'ready' && (
        <>
          <nav aria-label={moveStrings.title}>
            {state.path.map((crumb, index) => (
              <span key={crumb.id}>
                {index > 0 && ' / '}
                {index === state.path.length - 1 ? (
                  <span aria-current="page">{crumb.name}</span>
                ) : (
                  <button type="button" onClick={() => setFolder(crumb.id)}>
                    {crumb.name}
                  </button>
                )}
              </span>
            ))}
          </nav>
          {state.folders.length === 0 ? (
            <p>{moveStrings.empty}</p>
          ) : (
            <ul>
              {state.folders.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={picked === item.id}
                    disabled={movingIds.includes(item.id)}
                    onClick={() => setPicked(item.id)}
                    onDoubleClick={() => setFolder(item.id)}
                  >
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Button onClick={onCancel}>{moveStrings.cancel}</Button>
      <Button variant="primary" disabled={target === undefined || movingIds.includes(target)} onClick={() => target !== undefined && onConfirm(target)}>
        {moveStrings.confirm}
      </Button>
    </div>
  );
}
