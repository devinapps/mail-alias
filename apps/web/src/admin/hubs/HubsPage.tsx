import { Fragment, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import { listSelectableHubs } from '../api';
import { AddHubForm } from './AddHubForm';
import { CapacityDialog } from './CapacityDialog';
import { DelegationCheck } from './DelegationCheck';
import { HubToggle } from './HubToggle';
import './hubs.css';

// DSN-1/API-38: GET /api/admin/hubs; `load_google` là tải đọc từ Google (SPEC-2/R-12), `stored_load` chỉ để đối soát nên không hiện ở đây.
interface Hub {
  id: string;
  address: string;
  state: 'enabled' | 'disabled';
  retiring: boolean;
  capacity: number;
  load_google: number;
}

type Status = 'loading' | 'ready' | 'failed';

// SPEC-6/R-09, R-10, R-16, SPEC-2/R-13: mọi hub (kể cả hub đã tắt) theo thứ tự thêm như API trả; cột Thao tác có nút tắt/bật hub.
export function HubsPage() {
  const strings = useStrings();
  const text = strings.admin.hubs;
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  // SPEC-6/R-16: dòng lỗi dưới hàng hub, theo id; tải lại danh sách thì xóa.
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  // SPEC-6/R-09: id các hub có trong ô chọn hub của form tạo alias (DSN-1/API-39, đã tính retiring và tải cộng chỗ giữ); null khi không đọc được.
  const [selectable, setSelectable] = useState<Set<string> | null>(null);
  const [editing, setEditing] = useState<Hub>();

  const load = async () => {
    setStatus('loading');
    setRowErrors({});
    const selectableRequest = listSelectableHubs().then(
      (result) => new Set(result.items.map((item) => item.id)),
      () => null,
    );
    try {
      const response = await apiFetch('/api/admin/hubs');
      if (!response.ok) {
        // 401: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
        if (response.status !== 401) setStatus('failed');
        return;
      }
      setHubs(((await response.json()) as { items: Hub[] }).items);
      setSelectable(await selectableRequest);
      setStatus('ready');
    } catch {
      setStatus('failed');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // SPEC-6/R-09, SPEC-2/R-11: hub đang bật mà không có trong ô chọn hub; không đọc được ô chọn thì xét retiring và tải Google ≥ sức chứa.
  const full = (hub: Hub) => hub.state === 'enabled' && (selectable === null ? hub.retiring || hub.load_google >= hub.capacity : !selectable.has(hub.id));

  return (
    <main className="hubs-page">
      <h1>{text.title}</h1>
      {/* SPEC-6/R-28: form thêm hub và danh sách mỗi cái một thẻ surface. */}
      {status !== 'loading' && (
        <div className="admin-card">
          <AddHubForm onAdded={() => void load()} />
        </div>
      )}
      <div className="admin-card hubs-list">
        {status === 'loading' && <Skeleton label={strings.loadingSession} />}
        {status === 'failed' && <ErrorBanner message={text.failed} retryLabel={text.retry} onRetry={() => void load()} />}
        {status === 'ready' && hubs.length === 0 && <EmptyState message={text.empty} />}
        {status === 'ready' && hubs.length > 0 && (
          <table aria-label={text.title} className="hubs-table">
            <thead>
              <tr>
                <th>{text.columns.address}</th>
                <th>{text.columns.state}</th>
                <th>{text.columns.load}</th>
                <th>{text.columns.actions}</th>
              </tr>
            </thead>
            <tbody>
              {hubs.map((hub) => (
                <Fragment key={hub.id}>
                  <tr>
                    <td data-label={text.columns.address}>{hub.address}</td>
                    <td data-label={text.columns.state}>
                      <span className="hub-badge" data-state={hub.state}>
                        {text.states[hub.state] ?? hub.state}
                      </span>
                    </td>
                    <td data-label={text.columns.load}>
                      {`${hub.load_google}/${hub.capacity}`}
                      {full(hub) && (
                        <div>
                          <small>{text.full}</small>
                        </div>
                      )}
                    </td>
                    <td data-label={text.columns.actions}>
                      <HubToggle
                        hub={hub}
                        onChanged={() => void load()}
                        onError={(message) => setRowErrors(({ [hub.id]: _old, ...rest }) => (message === undefined ? rest : { ...rest, [hub.id]: message }))}
                      />
                      {/* SPEC-6/R-17 */}
                      <Button onClick={() => setEditing(hub)}>{text.actions.editCapacity}</Button>
                    </td>
                  </tr>
                  {rowErrors[hub.id] !== undefined && (
                    <tr className="hub-error-row">
                      <td colSpan={4} role="alert" className="hub-row-error">
                        {rowErrors[hub.id]}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {/* SPEC-6/R-18, AC-119: ở mọi nhánh trừ đang tải, kể cả khi danh sách lỗi; kết quả nằm dưới banner lỗi tải. */}
      {/* SPEC-6/R-28: nút "Kiểm delegation" nằm ở hàng tiêu đề, canh phải (bố cục ở hubs.css); kết quả nằm dưới danh sách. */}
      {status !== 'loading' && (
        <div className="hubs-delegation">
          <DelegationCheck />
        </div>
      )}
      {editing !== undefined && (
        <CapacityDialog
          hub={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void load();
          }}
        />
      )}
    </main>
  );
}
