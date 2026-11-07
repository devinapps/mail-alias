import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { formatCompanyTime } from '../format-time';
import { currentStrings, useStrings } from '../i18n';
import { MailFrame } from '../mail/MailLayout';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Skeleton } from '../ui/Skeleton';
import './security-history.css';

interface Entry {
  kind: string;
  actor: string;
  at: string;
  sourceIp: string;
}

// Khớp DEFAULT_LIMIT của apps/api/src/auth/security-history.controller.ts: trả đủ một trang thì có thể còn trang sau.
const PAGE_SIZE = 50;

const kindLabel = (kind: string): string => (currentStrings().securityHistory.kinds as Record<string, string>)[kind] ?? currentStrings().securityHistory.otherKind;

// DSN-1/API-05, SPEC-1/R-15: chỉ đọc lịch sử của chính mình; không có thao tác sửa hay xóa.
export function SecurityHistoryPage() {
  const strings = useStrings();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  const load = async (offset: number) => {
    setPending(true);
    setFailed(false);
    try {
      const response = await apiFetch(`/api/me/security-history?limit=${PAGE_SIZE}&offset=${offset}`);
      if (!response.ok) {
        if (response.status !== 401) setFailed(true);
        return;
      }
      const page = (await response.json()) as Entry[];
      setEntries((current) => (offset === 0 ? page : [...current, ...page]));
      setMore(page.length === PAGE_SIZE);
      setLoaded(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    void load(0);
  }, []);

  const text = strings.securityHistory;
  const { columns } = text;
  // SPEC-7/R-04: đúng một trong bốn trạng thái; nút Thử lại chỉ có khi lần tải đầu lỗi. Lỗi khi Xem thêm giữ nguyên bảng đã tải.
  return (
    <MailFrame>
      <main className="history-page">
        <h1>{text.title}</h1>
        {!loaded && !failed && <Skeleton label={strings.loadingSession} />}
        {failed && (loaded ? <ErrorBanner message={text.failed} /> : <ErrorBanner message={text.failed} retryLabel={text.retry} onRetry={() => void load(0)} />)}
        {loaded && entries.length === 0 && <EmptyState message={text.empty} />}
        {entries.length > 0 && (
          <table aria-label={text.title} className="history-table">
            <thead>
              <tr>
                <th>{columns.kind}</th>
                <th>{columns.actor}</th>
                <th>{columns.at}</th>
                <th>{columns.sourceIp}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, index) => (
                <tr key={`${entry.at}-${index}`}>
                  <td data-label={columns.kind}>{kindLabel(entry.kind)}</td>
                  <td data-label={columns.actor}>{entry.actor}</td>
                  <td data-label={columns.at}>{formatCompanyTime(entry.at)}</td>
                  <td data-label={columns.sourceIp}>{entry.sourceIp}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {more && (
          <Button className="history-more" disabled={pending} onClick={() => void load(entries.length)}>
            {text.more}
          </Button>
        )}
      </main>
    </MailFrame>
  );
}
