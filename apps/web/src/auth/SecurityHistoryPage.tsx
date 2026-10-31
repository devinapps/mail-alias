import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { formatCompanyTime } from '../format-time';
import { strings } from '../i18n/vi';

interface Entry {
  kind: string;
  actor: string;
  at: string;
  sourceIp: string;
}

// Khớp DEFAULT_LIMIT của apps/api/src/auth/security-history.controller.ts: trả đủ một trang thì có thể còn trang sau.
const PAGE_SIZE = 50;

const kindLabel = (kind: string): string => (strings.securityHistory.kinds as Record<string, string>)[kind] ?? strings.securityHistory.otherKind;

// DSN-1/API-05, SPEC-1/R-15: chỉ đọc lịch sử của chính mình; không có thao tác sửa hay xóa.
export function SecurityHistoryPage() {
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

  return (
    <main>
      <h1>{strings.securityHistory.title}</h1>
      {failed && <p role="alert">{strings.securityHistory.failed}</p>}
      {failed && !loaded && (
        <button type="button" disabled={pending} onClick={() => void load(0)}>
          {strings.securityHistory.retry}
        </button>
      )}
      {loaded && entries.length === 0 && <p>{strings.securityHistory.empty}</p>}
      {entries.length > 0 && (
        <table aria-label={strings.securityHistory.title}>
          <thead>
            <tr>
              <th>{strings.securityHistory.columns.kind}</th>
              <th>{strings.securityHistory.columns.actor}</th>
              <th>{strings.securityHistory.columns.at}</th>
              <th>{strings.securityHistory.columns.sourceIp}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={`${entry.at}-${index}`}>
                <td>{kindLabel(entry.kind)}</td>
                <td>{entry.actor}</td>
                <td>{formatCompanyTime(entry.at)}</td>
                <td>{entry.sourceIp}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {more && (
        <button type="button" disabled={pending} onClick={() => void load(entries.length)}>
          {strings.securityHistory.more}
        </button>
      )}
    </main>
  );
}
