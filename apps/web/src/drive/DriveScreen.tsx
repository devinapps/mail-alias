import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { loadCompanyTimezone } from '../mail/company-config';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Skeleton } from '../ui/Skeleton';
import {
  type Crumb,
  DriveApiError,
  type DriveItem,
  type DrivePage,
  type DriveSort,
  type DriveUsage,
  type DriveView,
  fetchItems,
  fetchUsage,
  searchItems,
  type SortOrder,
} from './api';
import './drive.css';

// Chuỗi hiện cho người dùng của màn hình Drive (DSN-1/RZ-10: chuỗi gom một chỗ).
export const driveStrings = {
  sidebar: 'Drive',
  views: { folder: 'My Drive', recent: 'Recent', starred: 'Starred', trash: 'Trash' },
  breadcrumb: 'Đường dẫn thư mục',
  searchLabel: 'Tìm trong Drive',
  columns: { star: 'Gắn sao', name: 'Name', location: 'Location', owner: 'Owner', modified: 'Last modified', size: 'Size' },
  owner: 'tôi',
  shared: 'Shared',
  starred: 'Đã gắn sao',
  kind: { folder: 'Thư mục', file: 'Tệp' } as Record<string, string>,
  loading: 'Đang tải…',
  loadError: 'Chưa tải được danh sách Drive. Google đang tạm thời gặp lỗi.',
  tryAgain: 'Try again',
  loadMore: 'Load more',
  usageUnavailable: 'Storage usage unavailable',
  folderGone: 'Thư mục này không còn. Đã quay về My Drive.',
  // PLAN-10/TK-12: câu báo rỗng mỗi view (Claude viết, owner xác nhận khi duyệt giao diện).
  emptyByView: {
    folder: 'Thư mục này chưa có mục nào.',
    recent: 'Chưa có tệp nào được sửa gần đây.',
    starred: 'Bạn chưa gắn sao mục nào.',
    trash: 'Thùng rác trống.',
  },
  emptySearch: 'Không tìm thấy mục nào khớp.',
};

type Column = keyof typeof driveStrings.columns;

const VIEWS: DriveView[] = ['folder', 'recent', 'starred', 'trash'];
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const decimal = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

// SPEC-9/R-09, DSN-3/RZ-09: đơn vị nhị phân (1 GB = 2^30 byte), tối đa một chữ số thập phân dấu phẩy: "3,5 GB".
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${decimal.format(value)} ${UNITS[unit]}`;
}

// SPEC-9/R-04, DSN-3/RZ-04: chỉ ngày, theo múi giờ công ty chứ không theo thiết bị.
function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

const errorText = (error: unknown) => (error instanceof DriveApiError && error.text) || driveStrings.loadError;

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; page: DrivePage; loadingMore: boolean; moreError?: string };

function UsageBar({ usage }: { usage: DriveUsage | undefined }) {
  if (usage === undefined) return null;
  // SPEC-9/R-09: không biết dung lượng thì ghi rõ, Drive vẫn dùng được.
  if ('unavailable' in usage) return <p className="drive-usage-text">{driveStrings.usageUnavailable}</p>;
  const percent = Math.min(100, Math.round((usage.usedBytes / usage.capBytes) * 100));
  const text = `${formatBytes(usage.usedBytes)} of ${formatBytes(usage.capBytes)} used`;
  return (
    <div className="drive-usage">
      <div className="drive-usage-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={text}>
        <div style={{ width: `${percent}%` }} />
      </div>
      <p className="drive-usage-text">{text}</p>
    </div>
  );
}

const folderLink = (id: string) => `?${new URLSearchParams({ view: 'folder', folder: id })}`;

// SPEC-9/R-17, DSN-3/RZ-17: sâu hơn 4 cấp thì phần giữa thành dấu ba chấm, tooltip liệt kê mọi thư mục; bấm thì mở ra.
function Breadcrumb({ path }: { path: Crumb[] }) {
  const [expanded, setExpanded] = useState(false);
  if (path.length === 0) return null;
  const last = path[path.length - 1];
  const collapsed = path.length > 4 && !expanded;
  const part = (crumb: Crumb) => (
    <li key={crumb.id}>{crumb === last ? <span aria-current="page">{crumb.name}</span> : <Link to={folderLink(crumb.id)}>{crumb.name}</Link>}</li>
  );
  return (
    <nav aria-label={driveStrings.breadcrumb} className="drive-breadcrumb">
      <ol>
        {collapsed ? (
          <>
            {part(path[0])}
            <li>
              <button type="button" className="drive-crumb-more" title={path.map((crumb) => crumb.name).join(' / ')} onClick={() => setExpanded(true)}>
                …
              </button>
            </li>
            {part(last)}
          </>
        ) : (
          path.map(part)
        )}
      </ol>
    </nav>
  );
}

function KindIcon({ kind }: { kind: string }) {
  return (
    <svg className="drive-kind" role="img" aria-label={driveStrings.kind[kind] ?? driveStrings.kind.file} viewBox="0 0 16 16" width="16" height="16">
      {kind === 'folder' ? <path d="M1 4h5l1.5 1.5H15V13H1z" /> : <path d="M3 1h7l3 3v11H3z" />}
    </svg>
  );
}

interface DriveRowProps {
  item: DriveItem;
  timeZone: string;
  showLocation: boolean;
}

// Một dòng mục; chọn, mở, menu (PLAN-10/TK-13..TK-15) gắn vào đây.
export function DriveRow({ item, timeZone, showLocation }: DriveRowProps) {
  return (
    <tr data-item-id={item.id}>
      <td className="drive-star">{item.starred && <span aria-label={driveStrings.starred}>★</span>}</td>
      <td>
        <span className="drive-name">
          <KindIcon kind={item.kind} />
          <span>{item.name}</span>
          {item.shared && <span className="drive-badge">{driveStrings.shared}</span>}
        </span>
      </td>
      {showLocation && <td>{(item.location ?? []).map((part) => part.name).join(' / ')}</td>}
      {/* SPEC-9/R-04: không bao giờ hiện hộp thư hub; chủ luôn là "tôi". */}
      <td>{driveStrings.owner}</td>
      <td>{formatDate(item.modifiedAt, timeZone)}</td>
      <td>{item.size === null ? '—' : formatBytes(item.size)}</td>
    </tr>
  );
}

const SORTABLE: Partial<Record<Column, DriveSort>> = { name: 'name', modified: 'modifiedTime', size: 'size' };
type SortState = { by: DriveSort; order: SortOrder } | undefined;

interface DriveTableProps {
  items: DriveItem[];
  timeZone: string;
  search: boolean;
  sort: SortState;
  onSort: (by: DriveSort) => void;
}

// SPEC-9/R-17: cột sao, tên, chủ, sửa lần cuối, cỡ; sắp ở máy chủ khi bấm tiêu đề cột. Kết quả tìm thêm cột vị trí và không sắp.
function DriveTable({ items, timeZone, search, sort, onSort }: DriveTableProps) {
  const columns: Column[] = search ? ['star', 'name', 'location', 'owner', 'modified', 'size'] : ['star', 'name', 'owner', 'modified', 'size'];
  return (
    <table className="drive-table">
      <thead>
        <tr>
          {columns.map((column) => {
            const by = search ? undefined : SORTABLE[column];
            const label = driveStrings.columns[column];
            const order = by !== undefined && sort?.by === by ? sort.order : undefined;
            return (
              <th key={column} aria-sort={order === undefined ? undefined : order === 'asc' ? 'ascending' : 'descending'}>
                {column === 'star' ? (
                  <span className="ui-visually-hidden">{label}</span>
                ) : by === undefined ? (
                  label
                ) : (
                  <button type="button" className="drive-sort" onClick={() => onSort(by)}>
                    {label}
                  </button>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <DriveRow key={item.id} item={item} timeZone={timeZone} showLocation={search} />
        ))}
      </tbody>
    </table>
  );
}

// SPEC-9/F-01, R-17, R-18, DSN-3/RZ-17: màn hình Drive; trạng thái ở URL ?view=&folder=&q=.
export function DriveScreen() {
  const [params, setParams] = useSearchParams();
  const rawView = params.get('view');
  const view: DriveView = VIEWS.includes(rawView as DriveView) ? (rawView as DriveView) : 'folder';
  const folder = view === 'folder' ? (params.get('folder') ?? undefined) : undefined;
  const q = params.get('q') ?? '';
  const searching = q !== '';
  const [query, setQuery] = useState(q);
  const [sort, setSort] = useState<SortState>();
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [timeZone, setTimeZone] = useState<string>();
  const [usage, setUsage] = useState<DriveUsage>();
  const [notice, setNotice] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // Tăng mỗi lần tải lại để kết quả cũ về muộn bị bỏ.
  const generation = useRef(0);

  useEffect(() => {
    void fetchUsage().then(setUsage);
    void loadCompanyTimezone().then(setTimeZone);
  }, []);

  useEffect(() => setQuery(q), [q]);

  const load = (pageToken?: string) => (searching ? searchItems(q, pageToken) : fetchItems({ view, folder, sort: sort?.by, order: sort?.order, pageToken }));

  useEffect(() => {
    const mine = ++generation.current;
    setState({ status: 'loading' });
    load().then(
      (page) => {
        if (generation.current === mine) setState({ status: 'ready', page, loadingMore: false });
      },
      (error: unknown) => {
        if (generation.current !== mine) return;
        // SPEC-9/R-17: thư mục không còn thì báo và quay về My Drive.
        if (error instanceof DriveApiError && error.status === 404 && folder !== undefined) {
          setNotice(driveStrings.folderGone);
          setParams({ view: 'folder' });
          return;
        }
        setState({ status: 'error', message: errorText(error) });
      },
    );
    // `load` chỉ đọc các khóa này.
  }, [view, folder, q, sort, attempt]);

  // Thông báo thư mục mất chỉ ở lại trên My Drive vừa quay về.
  useEffect(() => {
    if (folder !== undefined || view !== 'folder' || searching) setNotice(undefined);
  }, [folder, view, searching]);

  const loadMore = (pageToken: string) => {
    const mine = generation.current;
    setState((current) => (current.status === 'ready' ? { ...current, loadingMore: true, moreError: undefined } : current));
    load(pageToken).then(
      (next) => {
        if (generation.current !== mine) return;
        setState((current) =>
          current.status === 'ready'
            ? { status: 'ready', loadingMore: false, page: { ...current.page, items: [...current.page.items, ...next.items], nextPageToken: next.nextPageToken } }
            : current,
        );
      },
      (error: unknown) => {
        if (generation.current !== mine) return;
        setState((current) => (current.status === 'ready' ? { ...current, loadingMore: false, moreError: errorText(error) } : current));
      },
    );
  };

  // Lần bấm đầu sắp tăng, bấm lại cùng cột thì đảo.
  const onSort = (by: DriveSort) => setSort((current) => ({ by, order: current?.by === by && current.order === 'asc' ? 'desc' : 'asc' }));

  let list;
  if (state.status === 'loading' || timeZone === undefined) list = <Skeleton label={driveStrings.loading} />;
  else if (state.status === 'error') list = <ErrorBanner message={state.message} retryLabel={driveStrings.tryAgain} onRetry={() => setAttempt((n) => n + 1)} />;
  else {
    const { page, moreError } = state;
    const next = page.nextPageToken;
    list = (
      <>
        {/* SRC-39 error: banner trên danh sách có Thử lại, giữ dữ liệu đã tải. */}
        {moreError !== undefined && next !== null && <ErrorBanner message={moreError} retryLabel={driveStrings.tryAgain} onRetry={() => loadMore(next)} />}
        {page.items.length === 0 ? (
          <EmptyState message={searching ? driveStrings.emptySearch : driveStrings.emptyByView[view]} />
        ) : (
          <DriveTable items={page.items} timeZone={timeZone} search={searching} sort={sort} onSort={onSort} />
        )}
        {next !== null && moreError === undefined && (
          <Button className="drive-more" disabled={state.loadingMore} onClick={() => loadMore(next)}>
            {driveStrings.loadMore}
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="drive">
      <nav aria-label={driveStrings.sidebar} className="drive-sidebar">
        <ul>
          {VIEWS.map((item) => (
            <li key={item}>
              <Link to={`?view=${item}`} aria-current={!searching && item === view ? 'page' : undefined}>
                {driveStrings.views[item]}
              </Link>
            </li>
          ))}
        </ul>
        <UsageBar usage={usage} />
      </nav>
      <main className="drive-main">
        <form
          role="search"
          className="drive-search"
          onSubmit={(event) => {
            event.preventDefault();
            const value = query.trim();
            setParams(value === '' ? { view } : { q: value });
          }}
        >
          <input
            type="search"
            aria-label={driveStrings.searchLabel}
            placeholder={driveStrings.searchLabel}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        {notice !== undefined && <p className="drive-notice">{notice}</p>}
        {!searching && state.status === 'ready' && <Breadcrumb key={folder ?? view} path={state.page.breadcrumb} />}
        <section className="drive-list">{list}</section>
      </main>
    </div>
  );
}
