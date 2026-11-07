import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useStrings } from '../../i18n';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import { AddHubForm } from './AddHubForm';
import './hubs.css';

// DSN-1/API-38: GET /api/admin/hubs; `load_google` là tải đọc từ Google (SPEC-2/R-12), `stored_load` chỉ để đối soát nên không hiện ở đây.
interface Hub {
  id: string;
  address: string;
  state: 'enabled' | 'disabled';
  capacity: number;
  load_google: number;
}

type Status = 'loading' | 'ready' | 'failed';

// SPEC-6/R-09, R-10, SPEC-2/R-13: mọi hub (kể cả hub đã tắt) theo thứ tự thêm như API trả; chỉ đọc, không có nút ở từng hàng.
export function HubsPage() {
  const strings = useStrings();
  const text = strings.admin.hubs;
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [status, setStatus] = useState<Status>('loading');

  const load = async () => {
    setStatus('loading');
    try {
      const response = await apiFetch('/api/admin/hubs');
      if (!response.ok) {
        // 401: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
        if (response.status !== 401) setStatus('failed');
        return;
      }
      setHubs(((await response.json()) as { items: Hub[] }).items);
      setStatus('ready');
    } catch {
      setStatus('failed');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <main className="hubs-page">
      <h1>{text.title}</h1>
      {status !== 'loading' && <AddHubForm onAdded={() => void load()} />}
      <div className="hubs-list">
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
              </tr>
            </thead>
            <tbody>
              {hubs.map((hub) => (
                <tr key={hub.id}>
                  <td data-label={text.columns.address}>{hub.address}</td>
                  <td data-label={text.columns.state}>
                    <span className="hub-badge" data-state={hub.state}>
                      {text.states[hub.state] ?? hub.state}
                    </span>
                  </td>
                  <td data-label={text.columns.load}>{`${hub.load_google}/${hub.capacity}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
