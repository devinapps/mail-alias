import { type FormEvent, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { formatCompanyTime } from '../format-time';
import { useStrings } from '../i18n';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Skeleton } from '../ui/Skeleton';
import './audit.css';

interface Entry {
  actor: string;
  target: string;
  at: string;
  sourceIp: string | null;
  action: string;
  result: string;
}

interface Filter {
  account: string;
  from: string;
  to: string;
}

// Khớp DEFAULT_LIMIT của apps/api/src/audit/audit.controller.ts: trả đủ một trang thì có thể còn trang sau.
const PAGE_SIZE = 50;

const label = (labels: Record<string, string>, key: string, fallback: string): string => labels[key] ?? fallback;

// DSN-1/API-11, SPEC-1/R-19: chỉ đọc, lọc theo tài khoản và ngày (máy chủ tính ngày theo múi giờ công ty); không có thao tác sửa hay xóa.
export function AuditPage() {
  const strings = useStrings();
  const text = strings.admin.audit;
  const [form, setForm] = useState<Filter>({ account: '', from: '', to: '' });
  const [applied, setApplied] = useState<Filter>(form);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [invalidRange, setInvalidRange] = useState(false);
  const [pending, setPending] = useState(false);

  const load = async (filter: Filter, offset: number) => {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    for (const key of ['account', 'from', 'to'] as const) if (filter[key].trim() !== '') query.set(key, filter[key].trim());
    setPending(true);
    setFailed(false);
    setInvalidRange(false);
    // Bộ lọc mới: bỏ bản ghi của bộ lọc cũ ngay, để lỗi hay lúc chờ không hiện dữ liệu của alias khác.
    if (offset === 0) {
      setEntries([]);
      setMore(false);
      setLoaded(false);
    }
    try {
      const response = await apiFetch(`/api/admin/audit?${query}`);
      if (!response.ok) {
        if (response.status === 400) setInvalidRange(true);
        else if (response.status !== 401) setFailed(true);
        return;
      }
      const page = (await response.json()) as Entry[];
      setEntries((current) => (offset === 0 ? page : [...current, ...page]));
      // SPEC-6/R-05 (ASM-22): nút "Xem thêm" chỉ khi lần tải vừa rồi đủ 50; trang sau rỗng thì nút biến mất, không thông báo.
      setMore(page.length === PAGE_SIZE);
      setLoaded(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    void load(applied, 0);
  }, [applied]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    // Máy chủ từ chối from > to bằng 400; báo ngay và không gửi.
    if (form.from !== '' && form.to !== '' && form.from > form.to) {
      setInvalidRange(true);
      return;
    }
    // Lọc lại với cùng giá trị vẫn tải lại.
    if (form.account === applied.account && form.from === applied.from && form.to === applied.to) void load(form, 0);
    else setApplied(form);
  };

  return (
    <main className="audit-page">
      <h1>{text.title}</h1>
      {/* SPEC-6/R-28: bộ lọc và danh sách cùng một thẻ surface. */}
      <div className="admin-card audit-card">
        <form onSubmit={onSubmit} className="audit-filter">
          <label>
            {text.account}
            <input type="text" name="account" value={form.account} onChange={(event) => setForm({ ...form, account: event.target.value })} />
          </label>
          <label>
            {text.from}
            <input type="date" name="from" value={form.from} onChange={(event) => setForm({ ...form, from: event.target.value })} />
          </label>
          <label>
            {text.to}
            <input type="date" name="to" value={form.to} onChange={(event) => setForm({ ...form, to: event.target.value })} />
          </label>
          <Button type="submit" disabled={pending}>
            {text.apply}
          </Button>
        </form>
        {invalidRange && <ErrorBanner message={text.invalidRange} />}
        <div className="audit-list">
          {!loaded && !failed && <Skeleton label={strings.loadingSession} />}
          {failed && <ErrorBanner message={text.failed} retryLabel={text.retry} onRetry={() => void load(applied, 0)} />}
          {loaded && entries.length === 0 && <EmptyState message={text.empty} />}
          {entries.length > 0 && (
            <table aria-label={text.title} className="audit-table">
              <thead>
                <tr>
                  <th>{text.columns.at}</th>
                  <th>{text.columns.actor}</th>
                  <th>{text.columns.target}</th>
                  <th>{text.columns.action}</th>
                  <th>{text.columns.result}</th>
                  <th>{text.columns.sourceIp}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, index) => (
                  <tr key={`${entry.at}-${index}`}>
                    <td data-label={text.columns.at}>{formatCompanyTime(entry.at)}</td>
                    <td data-label={text.columns.actor}>{entry.actor}</td>
                    <td data-label={text.columns.target}>{entry.target}</td>
                    <td data-label={text.columns.action}>{label(text.actions, entry.action, text.otherAction)}</td>
                    <td data-label={text.columns.result}>{label(text.results, entry.result, text.otherResult)}</td>
                    <td data-label={text.columns.sourceIp}>{entry.sourceIp ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {more && (
        <Button className="audit-more" disabled={pending} onClick={() => void load(applied, entries.length)}>
          {text.more}
        </Button>
      )}
    </main>
  );
}
