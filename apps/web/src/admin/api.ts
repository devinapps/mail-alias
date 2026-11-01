import { apiFetch } from '../api/client';

// Chữ giao diện của màn hình tài khoản. DSN-1/RZ-10 muốn chuỗi nằm trong i18n/vi.ts nhưng tệp đó ngoài Files của PLAN-3/TK-24;
// khi được phép thì chuyển nguyên khối này sang `strings.admin.accounts`.
export const accountStrings = {
  title: 'Tài khoản',
  filter: 'Lọc theo địa chỉ hoặc tên hiển thị',
  apply: 'Lọc',
  empty: 'Không có tài khoản nào.',
  failed: 'Không tải được danh sách tài khoản. Hãy thử lại.',
  retry: 'Thử lại',
  previous: 'Trang trước',
  next: 'Trang sau',
  page: (page: number, total: number) => `Trang ${page} (${total} tài khoản)`,
  noHub: '—',
  columns: { address: 'Địa chỉ', displayName: 'Tên hiển thị', hub: 'Hub', role: 'Vai trò', state: 'Trạng thái', actions: 'Thao tác' },
  roles: { alias: 'Alias', admin: 'Admin' } as Record<string, string>,
  states: { enabled: 'Đang bật', disabled: 'Đã tắt', setup_incomplete: 'Thiết lập chưa xong', cleanup_pending: 'Đang chờ dọn' } as Record<string, string>,
  otherState: 'Trạng thái khác',
  actions: { delete: 'Xóa', disable: 'Tắt login', enable: 'Bật login', details: 'Chi tiết', createAlias: 'Tạo alias' },
  stateErrors: {
    notEnabled: 'Không tắt được: tài khoản không ở trạng thái đang bật.',
    notDisabled: 'Không bật được: tài khoản không ở trạng thái đã tắt.',
    cannotSelf: 'Không tự tắt login của chính mình.',
    lastAdmin: 'Không thực hiện được: đây là admin đang bật cuối cùng.',
    notFound: 'Không tìm thấy tài khoản.',
    unexpected: 'Không thực hiện được. Hãy thử lại.',
  },
  detail: { title: 'Chi tiết tài khoản', address: 'Địa chỉ', displayName: 'Tên hiển thị', hub: 'Hub', role: 'Vai trò', state: 'Trạng thái', close: 'Đóng' },
  dialog: {
    title: 'Xóa tài khoản',
    question: (address: string) => `Xóa ${address}? Việc này gỡ alias khỏi Google và không hoàn tác được.`,
    confirm: 'Xác nhận xóa',
    pending: 'Đang xóa…',
    cancel: 'Hủy',
    close: 'Đóng',
    leftoverTitle: 'Chưa gỡ hết. Tài khoản chuyển sang chờ dọn; bấm Xóa lần nữa để thử lại các phần còn sót:',
    leftover: (resource: string, detail: string) => `${resource}: ${detail}`,
    errors: {
      confirmAddress: 'Địa chỉ xác nhận không khớp tài khoản.',
      self: 'Không xóa được chính mình.',
      processing: 'Alias này đang được xử lý, hãy thử lại sau.',
      lastAdmin: 'Không xóa được admin đang bật cuối cùng.',
      notFound: 'Không tìm thấy tài khoản.',
      notReady: 'Chức năng xóa chưa sẵn sàng.',
      unexpected: 'Không xóa được. Hãy thử lại.',
    },
  },
  create: {
    title: 'Tạo alias',
    address: 'Địa chỉ alias',
    displayName: 'Tên hiển thị',
    password: 'Mật khẩu',
    hub: 'Hub',
    hubOption: (address: string, load: number, capacity: number) => `${address} (${load}/${capacity})`,
    hubsFailed: 'Không tải được danh sách hub.',
    noHub: 'Không có hub nào còn chỗ.',
    submit: 'Tạo alias',
    submitting: 'Đang tạo…',
    cancel: 'Hủy',
    result: (state: string) => `Đã tạo alias. Trạng thái: ${state}.`,
    fields: {
      address: { invalid_format: 'Địa chỉ không đúng định dạng.', domain_not_allowed: 'Tên miền của địa chỉ không được phép.' },
      display_name: { empty: 'Tên hiển thị không được để trống.', too_long: 'Tên hiển thị quá dài.' },
      hub_id: { required: 'Hãy chọn hub.', not_found: 'Hub không tồn tại.' },
    } as Record<string, Record<string, string>>,
    passwordRule: (rule: string) => `Mật khẩu chưa đạt yêu cầu (${rule}).`,
    errors: {
      invalid: 'Thông tin chưa hợp lệ.',
      exists: 'Địa chỉ này đã có tài khoản.',
      directory: (holder: string) => `Địa chỉ đang được Google dùng (${holder}).`,
      processing: 'Địa chỉ này đang được xử lý, hãy thử lại sau.',
      hubFull: 'Hub đã chọn đã đầy.',
      hubUnavailable: 'Hub đã chọn không dùng được.',
      noCapacity: 'Không còn hub nào có chỗ.',
      notReady: 'Chức năng tạo alias chưa sẵn sàng.',
      unexpected: 'Không tạo được alias. Hãy thử lại.',
    },
  },
};

export interface AccountItem {
  id: string;
  address: string;
  display_name: string;
  hub: { id: string; address: string } | null;
  role: 'alias' | 'admin';
  state: string;
}

export interface SelectableHubs {
  items: { id: string; address: string; load: number; capacity: number }[];
  default_hub_id: string | null;
}

export interface ApiFailure {
  status: number;
  code?: string;
  details?: unknown;
}

// DSN-1/API-30: trang đếm từ 1, mỗi trang 50 dòng; filter là chuỗi con trên địa chỉ hoặc tên hiển thị.
export const ACCOUNT_PAGE_SIZE = 50;

export async function readFailure(response: Response): Promise<ApiFailure> {
  const body = (await response.json().catch(() => ({}))) as { code?: string; details?: unknown };
  return { status: response.status, ...(body.code === undefined ? {} : { code: body.code }), ...(body.details === undefined ? {} : { details: body.details }) };
}

export async function listAccounts(page: number, filter: string): Promise<{ items: AccountItem[]; total: number }> {
  const query = new URLSearchParams({ page: String(page) });
  if (filter.trim() !== '') query.set('filter', filter.trim());
  const response = await apiFetch(`/api/admin/accounts?${query}`);
  if (!response.ok) throw await readFailure(response);
  return (await response.json()) as { items: AccountItem[]; total: number };
}

export async function listSelectableHubs(): Promise<SelectableHubs> {
  const response = await apiFetch('/api/admin/hubs/selectable');
  if (!response.ok) throw await readFailure(response);
  return (await response.json()) as SelectableHubs;
}

export interface CreateAliasInput {
  address: string;
  display_name: string;
  hub_id: string;
  password: string;
}

export async function createAlias(input: CreateAliasInput): Promise<{ state: string }> {
  const response = await apiFetch('/api/admin/aliases', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  if (!response.ok) throw await readFailure(response);
  return (await response.json()) as { state: string };
}

// SPEC-2/R-08, DSN-1/API-37: header phải là địa chỉ đích.
export type DeleteResult = { deleted: true } | { state: 'cleanup_pending'; leftovers: { resource: string; detail: string; last_error: string | null }[] };

export async function deleteAccount(id: string, address: string): Promise<DeleteResult> {
  const response = await apiFetch(`/api/admin/accounts/${id}`, { method: 'DELETE', headers: { 'x-confirm-address': address } });
  if (!response.ok) throw await readFailure(response);
  return (await response.json()) as DeleteResult;
}

// DSN-1/API-35, API-36.
export async function setLogin(id: string, action: 'disable' | 'enable'): Promise<void> {
  const response = await apiFetch(`/api/admin/accounts/${id}/${action}`, { method: 'POST' });
  if (!response.ok) throw await readFailure(response);
}
