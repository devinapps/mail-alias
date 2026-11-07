import { type FormEvent, useState } from 'react';
import { type AccountItem, type ApiFailure, setTemporaryPassword } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import './dialogs.css';

// SPEC-6/R-11: lỗi chính sách (SPEC-1/R-04) nêu từng luật như form tạo alias; lỗi khác một dòng chung (ASM-08); 401 do apiFetch đưa về đăng nhập.
function errorLines(failure: ApiFailure): string[] {
  if (failure.status === 401) return [];
  const violations = (failure.details as { violations?: string[] } | undefined)?.violations;
  if (failure.status === 400 && violations !== undefined && violations.length > 0) return violations.map((rule) => currentStrings().admin.accounts.create.passwordRule(rule));
  return [currentStrings().admin.accounts.reset.failed];
}

// SPEC-6/R-11 (2.0.0): popup trên lớp phủ như hộp thoại xóa; chỉ đóng bằng "Hủy" hoặc "Đóng" (lớp phủ và Esc không đóng).
// Mỗi lần mở là một component mới nên ô luôn trống; mật khẩu gửi nguyên văn, không cắt dấu cách (SPEC-1/R-04).
export function ResetPasswordDialog({ account, onClose }: { account: AccountItem; onClose: () => void }) {
  const strings = useStrings();
  const text = strings.admin.accounts.reset;
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrors([]);
    setPending(true);
    try {
      await setTemporaryPassword(account.id, password);
      setDone(true);
    } catch (failure) {
      setErrors(errorLines(failure as ApiFailure));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <section role="dialog" aria-modal="true" aria-label={text.title} className="dialog-box">
        <h2>{text.title}</h2>
        <p className="dialog-address">{account.address}</p>
        {done ? (
          <>
            <p role="status">{text.done(account.address)}</p>
            <div className="admin-form-actions">
              <Button onClick={onClose}>{text.close}</Button>
            </div>
          </>
        ) : (
          <form aria-label={text.title} className="admin-form" onSubmit={(event) => void onSubmit(event)}>
            <label>
              {text.password}
              <input type="password" name="temporary_password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            {errors.map((line) => (
              <ErrorBanner key={line} message={line} />
            ))}
            <div className="admin-form-actions">
              <Button type="submit" variant="primary" disabled={pending || password === ''}>
                {pending ? text.submitting : text.submit}
              </Button>
              <Button onClick={onClose}>{text.cancel}</Button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
