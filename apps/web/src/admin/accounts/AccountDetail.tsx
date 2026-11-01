import { type AccountItem, accountStrings } from '../api';

// SPEC-2/R-17, DF-09: hộp thư liên kết của admin chỉ đến từ cấu hình môi trường nên màn hình này chỉ đọc và không có ô nhập nào.
export function AccountDetail({ account, onClose }: { account: AccountItem; onClose?: () => void }) {
  const text = accountStrings.detail;
  return (
    <section aria-label={text.title}>
      <h2>{text.title}</h2>
      <dl>
        <dt>{text.address}</dt>
        <dd>{account.address}</dd>
        <dt>{text.displayName}</dt>
        <dd>{account.display_name}</dd>
        <dt>{text.role}</dt>
        <dd>{accountStrings.roles[account.role] ?? account.role}</dd>
        {account.hub !== null && (
          <>
            <dt>{text.hub}</dt>
            <dd>{account.hub.address}</dd>
          </>
        )}
        <dt>{text.state}</dt>
        <dd>{accountStrings.states[account.state] ?? accountStrings.otherState}</dd>
      </dl>
      {onClose !== undefined && (
        <button type="button" onClick={onClose}>
          {text.close}
        </button>
      )}
    </section>
  );
}
