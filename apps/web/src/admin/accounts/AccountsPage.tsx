import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ACCOUNT_PAGE_SIZE, type AccountItem, type ApiFailure, listAccounts, setLogin } from '../api';
import { strings } from '../../i18n/vi';
import { AccountDetail } from './AccountDetail';
import { CreateAliasForm } from './CreateAliasForm';
import { DeleteDialog } from './DeleteDialog';

function loginErrorText(failure: ApiFailure): string | undefined {
  const { stateErrors } = strings.admin.accounts;
  if (failure.status === 401) return undefined;
  if (failure.code === 'ACCOUNT_NOT_ENABLED') return stateErrors.notEnabled;
  if (failure.code === 'ACCOUNT_NOT_DISABLED') return stateErrors.notDisabled;
  if (failure.code === 'CANNOT_DISABLE_SELF') return stateErrors.cannotSelf;
  if (failure.code === 'LAST_ADMIN') return stateErrors.lastAdmin;
  if (failure.status === 404) return stateErrors.notFound;
  return stateErrors.unexpected;
}

// SPEC-2/P-01..P-03: danh sách tài khoản, tạo alias, xóa, tắt và bật lại login. Mọi quyết định (trạng thái, hub, xác nhận) do máy chủ; màn hình chỉ hiện kết quả.
export function AccountsPage() {
  const text = strings.admin.accounts;
  const [filterInput, setFilterInput] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AccountItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<AccountItem>();
  const [viewing, setViewing] = useState<AccountItem>();
  const [rowError, setRowError] = useState<string>();
  const [busyId, setBusyId] = useState<string>();

  const reload = useCallback(async () => {
    setFailed(false);
    try {
      const result = await listAccounts(page, filter);
      setItems(result.items);
      setTotal(result.total);
      setLoaded(true);
    } catch (failure) {
      if ((failure as ApiFailure).status !== 401) setFailed(true);
    }
  }, [page, filter]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const toggleLogin = async (account: AccountItem) => {
    setRowError(undefined);
    setBusyId(account.id);
    try {
      await setLogin(account.id, account.state === 'enabled' ? 'disable' : 'enable');
      await reload();
    } catch (failure) {
      setRowError(loginErrorText(failure as ApiFailure));
    } finally {
      setBusyId(undefined);
    }
  };

  const onFilter = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setFilter(filterInput);
  };

  return (
    <main>
      <h1>{text.title}</h1>
      <form onSubmit={onFilter}>
        <label>
          {text.filter}
          <input type="text" name="filter" value={filterInput} onChange={(event) => setFilterInput(event.target.value)} />
        </label>
        <button type="submit">{text.apply}</button>
      </form>
      {!creating && (
        <button type="button" onClick={() => setCreating(true)}>
          {text.actions.createAlias}
        </button>
      )}
      {creating && <CreateAliasForm onCreated={() => void reload()} onCancel={() => setCreating(false)} />}
      {failed && (
        <>
          <p role="alert">{text.failed}</p>
          <button type="button" onClick={() => void reload()}>
            {text.retry}
          </button>
        </>
      )}
      {rowError !== undefined && <p role="alert">{rowError}</p>}
      {loaded && items.length === 0 && <p>{text.empty}</p>}
      {items.length > 0 && (
        <table aria-label={text.title}>
          <thead>
            <tr>
              <th>{text.columns.address}</th>
              <th>{text.columns.displayName}</th>
              <th>{text.columns.hub}</th>
              <th>{text.columns.role}</th>
              <th>{text.columns.state}</th>
              <th>{text.columns.actions}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((account) => (
              <tr key={account.id}>
                <td>{account.address}</td>
                <td>{account.display_name}</td>
                <td>{account.hub?.address ?? text.noHub}</td>
                <td>{text.roles[account.role] ?? account.role}</td>
                <td>{text.states[account.state] ?? text.otherState}</td>
                <td>
                  <button type="button" onClick={() => setViewing(account)}>
                    {text.actions.details}
                  </button>
                  {(account.state === 'enabled' || account.state === 'disabled') && (
                    <button type="button" disabled={busyId === account.id} onClick={() => void toggleLogin(account)}>
                      {account.state === 'enabled' ? text.actions.disable : text.actions.enable}
                    </button>
                  )}
                  <button type="button" onClick={() => setDeleting(account)}>
                    {text.actions.delete}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {loaded && total > 0 && (
        <nav aria-label={text.page(page, total)}>
          <p>{text.page(page, total)}</p>
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {text.previous}
          </button>
          <button type="button" disabled={page * ACCOUNT_PAGE_SIZE >= total} onClick={() => setPage(page + 1)}>
            {text.next}
          </button>
        </nav>
      )}
      {viewing !== undefined && <AccountDetail account={viewing} onClose={() => setViewing(undefined)} />}
      {deleting !== undefined && <DeleteDialog account={deleting} onClose={() => setDeleting(undefined)} onChanged={() => void reload()} />}
    </main>
  );
}
