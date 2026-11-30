import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ACCOUNT_PAGE_SIZE, type AccountItem, type ApiFailure, listAccounts, setLogin } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { AdminRoleDialog } from '../AdminRoleDialog';
import { AccountDetail } from './AccountDetail';
import { AliasStepsDialog } from './AliasStepsDialog';
import { CreateAdminForm } from './CreateAdminForm';
import { CreateAliasForm } from './CreateAliasForm';
import { DeleteDialog } from './DeleteDialog';
import { ResetPasswordDialog } from './ResetPasswordDialog';
import { sessionStore } from '../../auth/session-store';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import './accounts.css';

function loginErrorText(failure: ApiFailure): string | undefined {
  const { stateErrors } = currentStrings().admin.accounts;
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
  const strings = useStrings();
  const text = strings.admin.accounts;
  const [filterInput, setFilterInput] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AccountItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [deleting, setDeleting] = useState<AccountItem>();
  const [viewing, setViewing] = useState<AccountItem>();
  const [resetting, setResetting] = useState<AccountItem>();
  const [roleTarget, setRoleTarget] = useState<AccountItem>();
  const [stepsTarget, setStepsTarget] = useState<AccountItem>();
  // SPEC-6/R-03: dòng của chính tài khoản đang đăng nhập không có nút "Đặt lại mật khẩu" (SPEC-1/R-14).
  const session = sessionStore.get();
  const myAddress = session.kind === 'active' ? session.session.address : undefined;
  const [rowError, setRowError] = useState<string>();
  const [busyId, setBusyId] = useState<string>();

  // SPEC-6/R-02: lần tải đầu, lọc và đổi trang hiện skeleton; tải lại sau khi tắt, bật, tạo hay xóa giữ bảng đang có.
  const load = useCallback(
    async (skeleton: boolean) => {
      if (skeleton) {
        setLoaded(false);
        setItems([]);
        setTotal(0);
      }
      setFailed(false);
      try {
        const result = await listAccounts(page, filter);
        setItems(result.items);
        setTotal(result.total);
        setLoaded(true);
      } catch (failure) {
        if ((failure as ApiFailure).status !== 401) setFailed(true);
      }
    },
    [page, filter],
  );
  const reload = useCallback(() => load(false), [load]);

  useEffect(() => {
    void load(true);
  }, [load]);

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
    // SPEC-6/AC-24: lọc lại đúng giá trị đang dùng vẫn tải lại (state không đổi thì effect không chạy).
    if (page === 1 && filterInput === filter) void load(true);
    setPage(1);
    setFilter(filterInput);
  };

  return (
    <main className="accounts-page">
      {/* SPEC-6/R-28: tiêu đề và hai nút chính cùng hàng, nút canh phải. */}
      <div className="admin-page-head">
        <h1>{text.title}</h1>
        <div className="admin-page-actions">
          {!creating && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              {text.actions.createAlias}
            </Button>
          )}
          {/* SPEC-6/R-13: nút "Tạo admin" cạnh nút "Tạo alias". */}
          <Button variant="primary" onClick={() => setCreatingAdmin(true)}>
            {text.createAdmin.open}
          </Button>
        </div>
      </div>
      {/* SPEC-6/R-04 (1.1.0): tạo xong thì popup đóng và danh sách tải lại ở trang và bộ lọc đang xem. */}
      {creating && (
        <CreateAliasForm
          onCreated={() => {
            setCreating(false);
            void reload();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      {/* SPEC-6/R-13: tạo xong thì popup đóng và danh sách tải lại ở đúng trang và bộ lọc. */}
      {creatingAdmin && (
        <CreateAdminForm
          onCreated={() => {
            setCreatingAdmin(false);
            void reload();
          }}
          onCancel={() => setCreatingAdmin(false)}
        />
      )}
      {rowError !== undefined && <ErrorBanner message={rowError} />}
      <div className="admin-card accounts-card">
        <form onSubmit={onFilter} className="accounts-filter">
          <label>
            {text.filter}
            <input type="text" name="filter" value={filterInput} onChange={(event) => setFilterInput(event.target.value)} />
          </label>
          <Button type="submit">{text.apply}</Button>
        </form>
        <div className="accounts-list">
          {!loaded && !failed && <Skeleton label={strings.loadingSession} />}
          {failed && <ErrorBanner message={text.failed} retryLabel={text.retry} onRetry={() => void load(true)} />}
          {loaded && items.length === 0 && <EmptyState message={text.empty} />}
          {items.length > 0 && (
            <table aria-label={text.title} className="accounts-table">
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
                    <td data-label={text.columns.address} className="account-address">
                      {/* SPEC-6/R-03 (2.0.0): địa chỉ là nút mở chi tiết, thay cho nút "Chi tiết". */}
                      <button type="button" className="account-address-link" onClick={() => setViewing(account)}>
                        {account.address}
                      </button>
                    </td>
                    <td data-label={text.columns.displayName}>{account.display_name}</td>
                    <td data-label={text.columns.hub}>{account.hub?.address ?? text.noHub}</td>
                    <td data-label={text.columns.role}>{text.roles[account.role] ?? account.role}</td>
                    <td data-label={text.columns.state}>
                      <span className="account-state" data-state={account.state}>
                        {text.states[account.state] ?? text.otherState}
                      </span>
                    </td>
                    <td data-label={text.columns.actions} className="account-actions">
                      {account.address !== myAddress && <Button onClick={() => setResetting(account)}>{text.actions.resetPassword}</Button>}
                      {/* Báo cáo kiểm thử 2026-11-09 (A2): admin không tự khóa hoặc tự xóa mình; máy chủ cũng chặn (CANNOT_DISABLE_SELF, CANNOT_DELETE_SELF). */}
                      {account.address !== myAddress && (account.state === 'enabled' || account.state === 'disabled') && (
                        <Button disabled={busyId === account.id} onClick={() => void toggleLogin(account)}>
                          {account.state === 'enabled' ? text.actions.disable : text.actions.enable}
                        </Button>
                      )}
                      {/* SPEC-6/R-14: alias thì "Cấp vai trò admin", admin thì "Thu hồi vai trò admin"; dòng của chính mình không có nút vai trò. */}
                      {account.address !== myAddress && (
                        <Button onClick={() => setRoleTarget(account)}>{account.role === 'admin' ? strings.admin.adminRole.revoke : strings.admin.adminRole.grant}</Button>
                      )}
                      {/* SPEC-6/R-15: chỉ dòng setup incomplete có "Xem bước". */}
                      {account.state === 'setup_incomplete' && <Button onClick={() => setStepsTarget(account)}>{text.steps.open}</Button>}
                      {account.address !== myAddress && <Button onClick={() => setDeleting(account)}>{text.actions.delete}</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {loaded && total > 0 && (
        <nav aria-label={text.page(page, total)} className="accounts-paging">
          <p>{text.page(page, total)}</p>
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {text.previous}
          </Button>
          <Button disabled={page * ACCOUNT_PAGE_SIZE >= total} onClick={() => setPage(page + 1)}>
            {text.next}
          </Button>
        </nav>
      )}
      {viewing !== undefined && <AccountDetail account={viewing} onClose={() => setViewing(undefined)} />}
      {resetting !== undefined && <ResetPasswordDialog key={resetting.id} account={resetting} onClose={() => setResetting(undefined)} />}
      {/* SPEC-6/R-14: máy chủ quyết định cần xác nhận (409 CONFIRMATION_REQUIRED) nên inUse luôn false; đóng popup thì danh sách tải lại. */}
      {roleTarget !== undefined && (
        <AdminRoleDialog
          key={roleTarget.id}
          accountId={roleTarget.id}
          address={roleTarget.address}
          inUse={false}
          action={roleTarget.role === 'admin' ? 'revoke' : 'grant'}
          onClose={() => {
            setRoleTarget(undefined);
            void reload();
          }}
          onChanged={() => undefined}
        />
      )}
      {/* SPEC-6/R-15: đóng popup bước thì danh sách tài khoản tải lại. */}
      {stepsTarget !== undefined && (
        <AliasStepsDialog
          key={stepsTarget.id}
          accountId={stepsTarget.id}
          onClose={() => {
            setStepsTarget(undefined);
            void reload();
          }}
        />
      )}
      {deleting !== undefined && <DeleteDialog account={deleting} onClose={() => setDeleting(undefined)} onChanged={() => void reload()} />}
    </main>
  );
}
