import { type DragEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import { File, FileText, FileType, Folder, Image, type LucideIcon, Plus, Presentation, Sheet } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { loadCompanyTimezone } from '../mail/company-config';
import { AppShell } from '../ui/AppShell';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { IconButton } from '../ui/IconButton';
import { Skeleton } from '../ui/Skeleton';
import {
  type Crumb,
  DriveApiError,
  type DriveItem,
  type DrivePage,
  type DriveSort,
  type DriveUsage,
  type DriveView,
  deleteForever,
  fetchItems,
  fetchUsage,
  requestDownload,
  restoreItems,
  searchItems,
  send,
  type SortOrder,
  trashItems,
  updateItem,
} from './api';
import { ItemMenu } from './ItemMenu';
import { MovePicker } from './MovePicker';
import { PreviewDialog } from './PreviewDialog';
import { ShareDialog } from './ShareDialog';
import { uploadErrorText, uploadFile, UploadPanel, type UploadRow, uploadStrings } from './UploadPanel';
import { clickSelect, contextSelect, emptySelection, type ItemAction, menuActions, type Selection } from './selection';
import { useDriveShortcuts } from './shortcuts';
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
  apps: 'Ứng dụng',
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
  // PLAN-10/TK-13: chữ tự chọn chờ owner xác nhận khi duyệt giao diện.
  star: 'Gắn sao',
  selectionBar: 'Mục đang chọn',
  selectedCount: (n: number) => `Đã chọn ${n}`,
  confirm: {
    trashText: (n: number) => `Chuyển ${n} mục vào Trash? Có thể khôi phục từ Trash.`,
    trashAction: 'Move to trash',
    // SPEC-9/R-12: xác nhận rõ "không hoàn tác được".
    deleteText: (n: number) => `Xóa vĩnh viễn ${n} mục? Việc này không hoàn tác được.`,
    deleteAction: 'Delete forever',
    cancel: 'Hủy',
  },
  rename: { label: 'Tên mới', save: 'Rename' },
  // DSN-3/RZ-21: thao tác hàng loạt báo "N trong M không … được".
  failed: {
    trash: (n: number, m: number) => `${n} trong ${m} không chuyển được`,
    restore: (n: number, m: number) => `${n} trong ${m} không khôi phục được`,
    star: (n: number, m: number) => `${n} trong ${m} không gắn sao được`,
    delete: (n: number, m: number) => `${n} trong ${m} không xóa được`,
    move: (n: number, m: number) => `${n} trong ${m} không di chuyển được`,
  },
  restoredToRoot: (n: number) => `${n} mục đã về My Drive vì thư mục cũ không còn.`,
  // PLAN-10/TK-15, SPEC-9/R-15: mục không đưa vào tệp nén được thì báo, không bỏ im lặng.
  missing: (names: string[]) => `Không đưa vào tệp nén được: ${names.join(', ')}`,
};

// DSN-3/API-04 (PLAN-10/TK-14): tạo thư mục, tên mặc định "Untitled folder" (SPEC-9/F-03).
const createFolder = (parentId: string, name: string) => send<{ item: DriveItem }>('POST', '/api/drive/folders', { parentId, name });
const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');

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

// SRC-60#L25: icon lucide theo loại tệp, suy từ trường kind (mimeType) sẵn có.
function kindIcon(kind: string): LucideIcon {
  if (kind === 'folder') return Folder;
  const type = kind.split(';')[0].trim().toLowerCase();
  if (type === 'application/pdf') return FileType;
  if (type.startsWith('image/')) return Image;
  if (/spreadsheet|ms-excel|text\/csv/.test(type)) return Sheet;
  if (/presentation|powerpoint/.test(type)) return Presentation;
  if (/document|msword|wordprocessing|^text\//.test(type)) return FileText;
  return File;
}

function KindIcon({ kind }: { kind: string }) {
  const Icon = kindIcon(kind);
  return <Icon className="drive-kind" role="img" aria-label={driveStrings.kind[kind] ?? driveStrings.kind.file} size={18} />;
}

interface RowHandlers {
  onSelect: (id: string, event: MouseEvent) => void;
  onOpen: (item: DriveItem) => void;
  onMenu: (id: string, event: MouseEvent) => void;
  onStar: (item: DriveItem) => void;
}

interface DriveRowProps extends Partial<RowHandlers> {
  item: DriveItem;
  timeZone: string;
  showLocation: boolean;
  selected?: boolean;
  inTrash?: boolean;
}

// Một dòng mục: click chọn, double-click mở, chuột phải mở menu (PLAN-10/TK-13).
export function DriveRow({ item, timeZone, showLocation, selected = false, inTrash = false, onSelect, onOpen, onMenu, onStar }: DriveRowProps) {
  return (
    <tr
      data-item-id={item.id}
      aria-selected={selected}
      className={selected ? 'drive-row-selected' : undefined}
      onClick={(event) => onSelect?.(item.id, event)}
      onDoubleClick={() => onOpen?.(item)}
      onContextMenu={(event) => onMenu?.(item.id, event)}
    >
      {/* SPEC-9/R-11, AC-60: mục trong Trash không có nút gắn sao. */}
      <td className="drive-star">
        {!inTrash && (
          <IconButton
            label={item.starred ? driveStrings.starred : driveStrings.star}
            aria-pressed={item.starred}
            icon={item.starred ? '★' : '☆'}
            onClick={(event) => {
              event.stopPropagation();
              onStar?.(item);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        )}
      </td>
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

interface DriveTableProps extends RowHandlers {
  items: DriveItem[];
  timeZone: string;
  search: boolean;
  sort: SortState;
  onSort: (by: DriveSort) => void;
  selectedIds: string[];
  inTrash: boolean;
}

// SPEC-9/R-17: cột sao, tên, chủ, sửa lần cuối, cỡ; sắp ở máy chủ khi bấm tiêu đề cột. Kết quả tìm thêm cột vị trí và không sắp.
function DriveTable({ items, timeZone, search, sort, onSort, selectedIds, inTrash, ...handlers }: DriveTableProps) {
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
          <DriveRow key={item.id} item={item} timeZone={timeZone} showLocation={search} selected={selectedIds.includes(item.id)} inTrash={inTrash} {...handlers} />
        ))}
      </tbody>
    </table>
  );
}

type Pending = { kind: 'trash' | 'delete'; ids: string[] } | { kind: 'rename'; item: DriveItem };

// Mặc định: hộp chia sẻ ShareDialog, tải về qua DSN-3/API-10 (PLAN-10/TK-15), hộp chọn thư mục MovePicker (PLAN-10/TK-14); truyền prop thì thay.
interface DriveScreenProps {
  onShare?: (item: DriveItem) => void;
  onMove?: (items: DriveItem[]) => void;
  onDownload?: (items: DriveItem[]) => void;
}

// Trình duyệt tải theo Content-Disposition của link ký (DSN-3/API-11).
function startDownload(url: string, name: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

function ConfirmDialog({ pending, onCancel, onConfirm }: { pending: Pending; onCancel: () => void; onConfirm: (name?: string) => void }) {
  const [name, setName] = useState(pending.kind === 'rename' ? pending.item.name : '');
  const c = driveStrings.confirm;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="drive-dialog-text" className="drive-dialog" style={{ position: 'fixed' }}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(name);
        }}
      >
        {pending.kind === 'rename' ? (
          <label id="drive-dialog-text">
            {driveStrings.rename.label}
            <input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
          </label>
        ) : (
          <p id="drive-dialog-text">{pending.kind === 'trash' ? c.trashText(pending.ids.length) : c.deleteText(pending.ids.length)}</p>
        )}
        <Button onClick={onCancel}>{c.cancel}</Button>
        <Button type="submit" variant="primary" autoFocus={pending.kind !== 'rename'}>
          {pending.kind === 'rename' ? driveStrings.rename.save : pending.kind === 'trash' ? c.trashAction : c.deleteAction}
        </Button>
      </form>
    </div>
  );
}

// SPEC-9/F-01, R-17, R-18, R-21, DSN-3/RZ-17, RZ-21: màn hình Drive; trạng thái ở URL ?view=&folder=&q=&preview=.
export function DriveScreen({ onShare, onMove, onDownload }: DriveScreenProps = {}) {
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
  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [pending, setPending] = useState<Pending>();
  const [newMenu, setNewMenu] = useState(false);
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [dragging, setDragging] = useState(false);
  const [moving, setMoving] = useState<DriveItem[]>();
  const [sharing, setSharing] = useState<DriveItem>();
  const previewId = params.get('preview') ?? undefined;
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadKey = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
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
    setSelection(emptySelection);
    setMenu(undefined);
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

  const items = state.status === 'ready' ? state.page.items : [];
  const order = items.map((item) => item.id);
  const chosen = items.filter((item) => selection.ids.includes(item.id));
  const inTrash = view === 'trash' && !searching;
  const closeMenu = useCallback(() => setMenu(undefined), []);

  const patchItems = (change: (list: DriveItem[]) => DriveItem[]) =>
    setState((current) => (current.status === 'ready' ? { ...current, page: { ...current.page, items: change(current.page.items) } } : current));
  const dropItems = (ids: string[]) => {
    patchItems((list) => list.filter((item) => !ids.includes(item.id)));
    setSelection((current) => ({ ids: current.ids.filter((id) => !ids.includes(id)) }));
  };
  const report = (failed: number, total: number, text: (n: number, m: number) => string, extra?: string) =>
    setNotice([failed > 0 ? text(failed, total) : undefined, extra].filter(Boolean).join(' ') || undefined);

  // SPEC-9/R-21, AC-67: thư mục mở trong Drive; tệp mở xem trước (?preview=, PLAN-10/TK-15 hiện). Trong Trash không mở gì (R-11).
  const openItem = (item: DriveItem) => {
    if (inTrash) return;
    if (item.kind === 'folder') setParams({ view: 'folder', folder: item.id });
    else
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.set('preview', item.id);
        return next;
      });
  };

  const setStar = async (targets: DriveItem[], starred: boolean) => {
    const results = await Promise.allSettled(targets.map((item) => updateItem(item.id, { starred })));
    const updated = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value.item] : []));
    patchItems((list) => list.map((item) => updated.find((u) => u.id === item.id) ?? item));
    report(targets.length - updated.length, targets.length, driveStrings.failed.star);
  };

  // SPEC-9/F-04, R-15: một lượt cho mọi mục chọn; nhiều mục hay thư mục thành một tệp nén.
  const download = async (ids: string[]) => {
    try {
      const link = await requestDownload(ids);
      startDownload(link.url, link.name);
      setNotice(link.missing.length > 0 ? driveStrings.missing(link.missing.map((item) => item.name)) : undefined);
    } catch (error) {
      setNotice(errorText(error));
    }
  };

  const closePreview = () =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('preview');
      return next;
    });

  const run = async (action: ItemAction, targets: DriveItem[]) => {
    const ids = targets.map((item) => item.id);
    const [first] = targets;
    switch (action) {
      case 'open':
      case 'preview':
        return openItem(first);
      case 'star':
      case 'unstar':
        return setStar(targets, action === 'star');
      case 'share':
        return onShare ? onShare(first) : setSharing(first);
      case 'move':
        return onMove ? onMove(targets) : setMoving(targets);
      case 'download':
        return onDownload ? onDownload(targets) : download(ids);
      case 'rename':
        return setPending({ kind: 'rename', item: first });
      case 'trash':
        return setPending({ kind: 'trash', ids });
      case 'deleteForever':
        return setPending({ kind: 'delete', ids });
      case 'restore': {
        try {
          const result = await restoreItems(ids);
          dropItems(result.done);
          report(result.failed.length, ids.length, driveStrings.failed.restore, result.restoredToRoot.length > 0 ? driveStrings.restoredToRoot(result.restoredToRoot.length) : undefined);
        } catch (error) {
          setNotice(errorText(error));
        }
      }
    }
  };

  const confirm = async (name?: string) => {
    if (pending === undefined) return;
    setPending(undefined);
    try {
      if (pending.kind === 'rename') {
        const { item } = await updateItem(pending.item.id, { name });
        patchItems((list) => list.map((current) => (current.id === item.id ? item : current)));
      } else if (pending.kind === 'trash') {
        const result = await trashItems(pending.ids);
        dropItems(result.done);
        report(result.failed.length, pending.ids.length, driveStrings.failed.trash);
      } else {
        // SPEC-9/R-12: chỉ gọi sau xác nhận.
        const result = await deleteForever(pending.ids);
        dropItems(result.done);
        report(pending.ids.length - result.done.length, pending.ids.length, driveStrings.failed.delete);
      }
    } catch (error) {
      setNotice(errorText(error));
    }
  };

  // SPEC-9/R-20, F-02: thư mục đang mở; đang ở Recent, Starred, Trash hay đang tìm thì là gốc và màn hình chuyển My Drive.
  const targetFolder = async (): Promise<string> => {
    if (view === 'folder' && !searching) {
      if (folder !== undefined) return folder;
      if (state.status === 'ready' && state.page.breadcrumb.length > 0) return state.page.breadcrumb[state.page.breadcrumb.length - 1].id;
    } else setParams({ view: 'folder' });
    return (await fetchItems({ view: 'folder' })).breadcrumb[0].id;
  };

  // DSN-3/RZ-20: mỗi file một lượt API-08, PUT, API-09, chạy cùng lúc; xong cả lượt thì tải lại danh sách.
  const upload = async (files: File[]) => {
    if (files.length === 0) return;
    const keyed = files.map((file) => ({ file, key: String(++uploadKey.current) }));
    const change = (key: string, row: Partial<UploadRow>) =>
      setUploads((current) => current.map((item) => (item.key === key ? ({ ...item, ...row } as UploadRow) : item)));
    setUploads(keyed.map(({ file, key }) => ({ key, name: file.name, status: 'uploading', percent: 0 })));
    let parentId: string;
    try {
      parentId = await targetFolder();
    } catch (error) {
      setUploads(keyed.map(({ file, key }) => ({ key, name: file.name, status: 'failed', error: uploadErrorText(error) })));
      return;
    }
    await Promise.all(
      keyed.map(({ file, key }) =>
        uploadFile(file, parentId, (percent) => change(key, { status: 'uploading', percent })).then(
          () => change(key, { status: 'done' }),
          (error: unknown) => change(key, { status: 'failed', error: uploadErrorText(error) }),
        ),
      ),
    );
    setAttempt((n) => n + 1);
    void fetchUsage().then(setUsage);
  };

  const newFolder = async () => {
    setNewMenu(false);
    try {
      await createFolder(await targetFolder(), uploadStrings.folderName);
      setAttempt((n) => n + 1);
    } catch (error) {
      setNotice(errorText(error));
    }
  };

  // SPEC-9/R-19, DSN-3/RZ-19: mỗi mục một PATCH {parentId}; mục đã chuyển rời danh sách đang xem.
  const move = async (parentId: string) => {
    if (moving === undefined) return;
    const targets = moving;
    setMoving(undefined);
    const results = await Promise.allSettled(targets.map((item) => updateItem(item.id, { parentId })));
    const done = targets.filter((_, index) => results[index].status === 'fulfilled').map((item) => item.id);
    if (view === 'folder' && !searching && parentId !== folder) dropItems(done);
    const failure = results.find((result) => result.status === 'rejected');
    report(targets.length - done.length, targets.length, driveStrings.failed.move, failure === undefined ? undefined : errorText(failure.reason));
  };

  // SPEC-9/R-12, R-21: Delete/Backspace trong Trash là xóa vĩnh viễn, nơi khác là chuyển vào Trash; luôn hỏi xác nhận.
  useDriveShortcuts({
    focusSearch: () => searchRef.current?.focus(),
    move: (step) => {
      if (order.length === 0) return;
      const at = selection.anchor === undefined ? -1 : order.indexOf(selection.anchor);
      const id = order[Math.min(order.length - 1, Math.max(0, at + step))];
      setSelection({ ids: [id], anchor: id });
    },
    open: () => {
      if (pending === undefined && chosen.length === 1) openItem(chosen[0]);
    },
    remove: () => {
      if (pending === undefined && chosen.length > 0) setPending({ kind: inTrash ? 'delete' : 'trash', ids: chosen.map((item) => item.id) });
    },
    selectAll: () => setSelection({ ids: order, anchor: order[0] }),
    openNew: () => setNewMenu(true),
    escape: () => {
      if (newMenu) setNewMenu(false);
      else if (sharing !== undefined) setSharing(undefined);
      else if (previewId !== undefined) closePreview();
      else if (moving !== undefined) setMoving(undefined);
      else if (pending !== undefined) setPending(undefined);
      else if (menu !== undefined) setMenu(undefined);
      else setSelection(emptySelection);
    },
  });

  const handlers: RowHandlers = {
    onSelect: (id, event) => setSelection((current) => clickSelect(current, order, id, { shift: event.shiftKey, toggle: event.metaKey || event.ctrlKey })),
    onOpen: openItem,
    onMenu: (id, event) => {
      event.preventDefault();
      setSelection((current) => contextSelect(current, id));
      setMenu({ x: event.clientX, y: event.clientY });
    },
    onStar: (item) => void setStar([item], !item.starred),
  };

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
          <DriveTable
            items={page.items}
            timeZone={timeZone}
            search={searching}
            sort={sort}
            onSort={onSort}
            selectedIds={selection.ids}
            inTrash={inTrash}
            {...handlers}
          />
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
    <AppShell
      menuLabel={driveStrings.sidebar}
      menu={
        <div className="drive-sidebar">
          {/* SPEC-5/R-17: cột menu của Drive: nút New rồi My Drive, Recent, Starred, Trash; thanh dung lượng (SPEC-9/R-09) cuối cột. */}
          <div style={{ position: 'relative' }}>
            <Button variant="primary" className="app-create" aria-haspopup="menu" aria-expanded={newMenu} onClick={() => setNewMenu((open) => !open)}>
              <Plus size={20} aria-hidden="true" />
              {uploadStrings.newButton}
            </Button>
            {newMenu && (
              <ul role="menu" className="drive-menu" style={{ position: 'absolute' }}>
                <li role="none">
                  <button type="button" role="menuitem" autoFocus onClick={() => void newFolder()}>
                    {uploadStrings.newFolder}
                  </button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setNewMenu(false);
                      fileInput.current?.click();
                    }}
                  >
                    {uploadStrings.fileUpload}
                  </button>
                </li>
              </ul>
            )}
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              aria-label={uploadStrings.fileUpload}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                void upload(files);
              }}
            />
          </div>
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
        </div>
      }
      search={
        // SPEC-5/R-17: ô tìm sẵn có của Drive ở thanh trên; phím / vẫn đưa tiêu điểm vào ô (SPEC-9/R-21).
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
            ref={searchRef}
            type="search"
            aria-label={driveStrings.searchLabel}
            placeholder={driveStrings.searchLabel}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
      }
    >
      {/* SPEC-9/R-20: kéo tệp qua trang thì hiện vùng thả; thả là tải lên. */}
      <div
        className="drive"
        style={{ position: 'relative' }}
        onDragEnter={(event) => {
          if (hasFiles(event)) setDragging(true);
        }}
        onDragOver={(event) => {
          if (hasFiles(event)) event.preventDefault();
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setDragging(false);
          void upload(Array.from(event.dataTransfer.files));
        }}
      >
        {dragging && (
          <div className="drive-drop" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            <p>{uploadStrings.dropHint}</p>
          </div>
        )}
        <main className="drive-main">
          {notice !== undefined && <p className="drive-notice">{notice}</p>}
          {!searching && state.status === 'ready' && <Breadcrumb key={folder ?? view} path={state.page.breadcrumb} />}
          <section className="drive-list app-card" style={{ position: 'relative' }}>
            {list}
            {/* DSN-3/RZ-21: thanh chọn nằm phủ, không đẩy danh sách. */}
            {chosen.length > 0 && (
              <div role="status" aria-label={driveStrings.selectionBar} className="drive-selection-bar" style={{ position: 'absolute', top: 0, right: 0 }}>
                {driveStrings.selectedCount(chosen.length)}
              </div>
            )}
          </section>
          {menu !== undefined && chosen.length > 0 && (
            <ItemMenu
              actions={menuActions(chosen, inTrash ? 'trash' : view)}
              x={menu.x}
              y={menu.y}
              onClose={closeMenu}
              onAction={(action) => {
                setMenu(undefined);
                void run(action, chosen);
              }}
            />
          )}
          {moving !== undefined && <MovePicker movingIds={moving.map((item) => item.id)} onCancel={() => setMoving(undefined)} onConfirm={(id) => void move(id)} />}
          <UploadPanel rows={uploads} onClose={() => setUploads([])} />
          {sharing !== undefined && <ShareDialog item={sharing} onClose={() => setSharing(undefined)} />}
          {previewId !== undefined && <PreviewDialog id={previewId} onClose={closePreview} onDownload={() => void download([previewId])} />}
          {pending !== undefined && <ConfirmDialog pending={pending} onCancel={() => setPending(undefined)} onConfirm={(name) => void confirm(name)} />}
        </main>
      </div>
    </AppShell>
  );
}
