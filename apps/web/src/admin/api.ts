import { apiFetch } from '../api/client';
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
// DSN-1/API-08: 204 khi đặt xong; 400 PASSWORD_POLICY_VIOLATED kèm details.violations.
export async function setTemporaryPassword(id: string, temporaryPassword: string): Promise<void> {
  const response = await apiFetch(`/api/admin/accounts/${id}/temporary-password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ temporaryPassword }) });
  if (!response.ok) throw await readFailure(response);
}

export async function setLogin(id: string, action: 'disable' | 'enable'): Promise<void> {
  const response = await apiFetch(`/api/admin/accounts/${id}/${action}`, { method: 'POST' });
  if (!response.ok) throw await readFailure(response);
}

// PLAN-7/TK-13: lời gọi API quản trị cho các màn hình 3.0.0 (SPEC-6). Lỗi trả về dạng ApiFailure; 401 đi qua apiFetch tới sessionStore (SPEC-6/R-25).
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(path, init);
  if (!response.ok) throw await readFailure(response);
  const text = await response.text();
  return (text === '' ? {} : JSON.parse(text)) as T;
}

const post = <T>(path: string, body?: unknown) =>
  call<T>(path, body === undefined ? { method: 'POST' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const segment = (value: string) => encodeURIComponent(value);

// DSN-1/API-32.
export const createAdmin = (input: { address: string; display_name: string; password: string }) =>
  post<{ account_id: string; state: 'enabled'; hub: null }>('/api/admin/admins', input);

// DSN-1/API-09, API-10: changed=false khi vai trò đã đúng.
export const grantAdminRole = (id: string, confirmed: boolean) =>
  post<{ changed: boolean }>(`/api/admin/accounts/${segment(id)}/admin-role`, confirmed ? { confirmed: true } : {});
export const revokeAdminRole = (id: string) => call<{ changed: boolean }>(`/api/admin/accounts/${segment(id)}/admin-role`, { method: 'DELETE' });

// DSN-1/API-33, API-34.
export interface AliasStep {
  step: string;
  status: string;
  error: string | null;
  first_call_at: string | null;
}
export const listAliasSteps = (id: string) => call<{ steps: AliasStep[] }>(`/api/admin/aliases/${segment(id)}/steps`);
export const retryAlias = (id: string) => post<{ account_id: string; state: string; steps: AliasStep[] }>(`/api/admin/aliases/${segment(id)}/retry`, {});

// DSN-1/API-41, API-42, API-43.
export const setHubState = (id: string, action: 'disable' | 'enable') => post<{ state: 'disabled' | 'enabled' }>(`/api/admin/hubs/${segment(id)}/${action}`);
export const setHubCapacity = (id: string, capacity: number) =>
  call<{ capacity: number; accepting_new: boolean }>(`/api/admin/hubs/${segment(id)}/capacity`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ capacity }),
  });

// DSN-1/API-58.
export interface DelegationResult {
  subject: string;
  scope: string;
  ok: boolean;
  explanation: string | null;
}
export const checkDelegation = () => post<{ results: DelegationResult[] }>('/api/admin/health/delegation');

// DSN-1/API-48.
export interface JobItemView {
  account_id: string;
  result: 'pending' | 'done' | 'error';
  error: string | null;
  downtime_ms: number | null;
  uncopied: string[];
}
export interface JobView {
  kind: string;
  status: 'running' | 'done';
  items: JobItemView[];
  calendar_files_not_copied?: boolean;
}
export const getJob = (id: string) => call<JobView>(`/api/admin/jobs/${segment(id)}`);
export const isJobDone = (job: JobView) => job.status === 'done';

// DSN-1/API-53, API-54, API-55.
export interface UpgradePlanItem {
  address: string;
  action: 'upgrade' | 'already_group' | 'skipped_admin' | 'not_plain_alias';
}
export const previewUpgrades = (addresses: string[]) => post<{ items: UpgradePlanItem[] }>('/api/admin/upgrades/preview', { addresses });
export const startUpgrades = (addresses: string[]) => post<{ job_id: string }>('/api/admin/upgrades', { addresses });
export const rollbackUpgrade = (address: string) => post<{ address: string }>(`/api/admin/upgrades/${segment(address)}/rollback`);

// DSN-1/API-49, API-50, API-51.
export type ConversionStep =
  | { step: 'copy' | 'catch_up_copy'; from: string; to: string; items: string[] }
  | { step: 'rename'; from: string; to: string }
  | { step: 'remove_auto_alias'; from: string; address: string }
  | { step: 'add_to_hub'; address: string; hub: string }
  | { step: 'ready_checks'; address: string };
export interface ConversionInput {
  employee_address: string;
  target_hub_id: string;
  display_name: string;
  password?: string;
  accepted_message_ids?: string[];
}
export const previewConversion = (input: { employee_address: string; target_hub_id: string }) =>
  post<{ steps: ConversionStep[]; ok: boolean }>('/api/admin/conversions/to-alias/preview', input);
export const startConversion = (input: ConversionInput) => post<{ job_id: string }>('/api/admin/conversions/to-alias', input);
export const deleteOldAccount = (jobId: string) =>
  post<Record<string, never>>(`/api/admin/conversions/${segment(jobId)}/delete-old-account`, { confirm_file_ownership_warning: true });

// DSN-1/API-56, API-57.
export interface AnnouncementInput {
  subject: string;
  body: string;
  retry_of?: string;
}
export const askAnnouncement = (input: AnnouncementInput) => post<{ n: number; prompt: string }>('/api/admin/announcements', { ...input, confirm: false });
export const sendAnnouncement = (input: AnnouncementInput) => post<{ announcement_id: string }>('/api/admin/announcements', { ...input, confirm: true });
export interface AnnouncementStatus {
  recipient_count: number;
  sent_count: number;
  failures: { account_id: string; address: string; error_text: string }[];
}
export const getAnnouncement = (id: string) => call<AnnouncementStatus>(`/api/admin/announcements/${segment(id)}`);
export const isAnnouncementDone = (status: AnnouncementStatus) => status.sent_count + status.failures.length >= status.recipient_count;

// DSN-1/API-59.
export interface ReconciliationItem {
  id: string;
  kind: 'google_only' | 'app_only' | 'stored_load_mismatch';
  address: string | null;
  app_value: string | null;
  google_value: string | null;
  acknowledged_at: string | null;
}
export interface ReconciliationReport {
  run_id: string | null;
  started_at: string | null;
  trigger: 'manual' | 'daily' | null;
  hubs: { hub_id: string; address: string; items: ReconciliationItem[] }[];
}
export const getReconciliation = () => call<ReconciliationReport>('/api/admin/reconciliation');
export const runReconciliation = () => post<{ run_id: string }>('/api/admin/reconciliation/run');
export const acknowledgeReconciliation = (itemId: string) => post<{ stored_load: number }>(`/api/admin/reconciliation/items/${segment(itemId)}/acknowledge`);
