import { type AccountItem } from '../api';
import { strings } from '../../i18n/vi';
import { Button } from '../../ui/Button';
import './dialogs.css';

// SPEC-2/R-17, DF-09: hộp thư liên kết của admin chỉ đến từ cấu hình môi trường nên màn hình này chỉ đọc và không có ô nhập nào.
export function AccountDetail({ account, onClose }: { account: AccountItem; onClose?: () => void }) {
  const text = strings.admin.accounts.detail;
  return (
    <section aria-label={text.title} className="admin-detail">
      <h2>{text.title}</h2>
      <dl>
        <dt>{text.address}</dt>
        <dd>{account.address}</dd>
        <dt>{text.displayName}</dt>
        <dd>{account.display_name}</dd>
        <dt>{text.role}</dt>
        <dd>{strings.admin.accounts.roles[account.role] ?? account.role}</dd>
        {account.hub !== null && (
          <>
            <dt>{text.hub}</dt>
            <dd>{account.hub.address}</dd>
          </>
        )}
        <dt>{text.state}</dt>
        <dd>{strings.admin.accounts.states[account.state] ?? strings.admin.accounts.otherState}</dd>
      </dl>
      {onClose !== undefined && (
        <Button onClick={onClose}>{text.close}</Button>
      )}
    </section>
  );
}
