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
