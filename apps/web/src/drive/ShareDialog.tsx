import { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { DriveApiError, type DriveItem, fetchPermissions, type Permission, removePermission, sharePermission, type ShareRole } from './api';
import '../admin/accounts/dialogs.css';

// PLAN-10/TK-15: chữ tự chọn chờ owner xác nhận khi duyệt giao diện; tên vai trò theo SPEC-9/DF-11.
export const shareStrings = {
  title: (name: string) => `Share "${name}"`,
  email: 'Email',
  role: 'Vai trò',
  note: 'Lời nhắn',
  submit: 'Share',
  close: 'Đóng',
  people: 'Người có quyền',
  owner: 'Chủ lưu trữ',
  remove: 'Gỡ quyền',
  loading: 'Đang tải danh sách quyền…',
  shared: 'Đã chia sẻ.',
  // SPEC-9/R-13, AC-38: báo riêng hai việc.
  mailNotSent: 'Đã cấp quyền, nhưng thư báo chưa gửi được.',
  error: 'Chưa chia sẻ được. Google đang tạm thời gặp lỗi.',
};

const ROLES: { value: ShareRole; label: string }[] = [
  { value: 'reader', label: 'Viewer' },
  { value: 'commenter', label: 'Commenter' },
  { value: 'writer', label: 'Editor' },
];
const roleLabel = (role: string) => ROLES.find((item) => item.value === role)?.label ?? role;
const errorText = (error: unknown) => (error instanceof DriveApiError && error.text) || shareStrings.error;
// SPEC-9/R-13, AC-39: chủ lưu trữ đứng cuối.
const ownerLast = (list: Permission[]) => [...list.filter((p) => !p.isOwner), ...list.filter((p) => p.isOwner)];

// SPEC-9/F-06, R-13: thêm người với vai trò và lời nhắn, xem và gỡ quyền; danh sách luôn là bản đọc lại từ server.
export function ShareDialog({ item, onClose }: { item: DriveItem; onClose: () => void }) {
  const [permissions, setPermissions] = useState<Permission[]>();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareRole>('reader');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchPermissions(item.id).then(
      (result) => setPermissions(result.permissions),
      (error: unknown) => setMessage(errorText(error)),
    );
  }, [item.id]);

  const share = async () => {
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await sharePermission(item.id, { email: email.trim(), role, note });
      setPermissions(result.permissions);
      setMessage(result.emailSent ? shareStrings.shared : shareStrings.mailNotSent);
      setEmail('');
      setNote('');
    } catch (error) {
      // SPEC-9/R-14, R-06: lỗi (cùng hub, đọc lại không có quyền) thì danh sách giữ nguyên.
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (permission: Permission) => {
    setMessage(undefined);
    try {
      setPermissions((await removePermission(item.id, permission.id)).permissions);
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-label={shareStrings.title(item.name)} className="dialog-box">
        <h2>{shareStrings.title(item.name)}</h2>
        <form
          className="drive-share-form"
          onSubmit={(event) => {
            event.preventDefault();
            void share();
          }}
        >
          <label>
            {shareStrings.email}
            <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoFocus />
          </label>
          <label>
            {shareStrings.role}
            <select value={role} onChange={(event) => setRole(event.target.value as ShareRole)}>
              {ROLES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {shareStrings.note}
            <textarea value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <Button type="submit" variant="primary" disabled={busy}>
            {shareStrings.submit}
          </Button>
        </form>
        {message !== undefined && <p role="status">{message}</p>}
        {permissions === undefined ? (
          <Skeleton label={shareStrings.loading} />
        ) : (
          <ul aria-label={shareStrings.people} className="drive-permissions">
            {ownerLast(permissions).map((permission) => (
              <li key={permission.id}>
                <span>{permission.isOwner ? shareStrings.owner : permission.email}</span>
                <span>{permission.isOwner ? '' : roleLabel(permission.role)}</span>
                {!permission.isOwner && (
                  <Button onClick={() => void remove(permission)}>{shareStrings.remove}</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="drive-dialog-actions">
          <Button onClick={onClose}>{shareStrings.close}</Button>
        </div>
      </div>
    </div>
  );
}
