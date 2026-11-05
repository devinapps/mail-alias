import { useRef, useState } from 'react';
import '../admin/accounts/dialogs.css';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { CalendarActionError, cancelEvent, resendEvent, rsvpEvent, type RsvpResponse, type Scope } from './api';

// Chữ của các thao tác trên sự kiện. "Đã lưu, nhưng gửi lời mời lỗi" là chữ của SPEC-8/F-01 bước 8; "Gửi lại", "lần này", "mọi lần" theo SPEC-8/R-18, R-13; còn lại tự chọn (chờ owner).
export const eventActionStrings = {
  edit: 'Sửa',
  cancelEvent: 'Hủy sự kiện',
  cancelTitle: 'Hủy sự kiện?',
  cancelQuestion: (count: number, address: string) => `Thư hủy sẽ được gửi tới ${count} khách từ ${address}.`,
  confirmCancel: 'Xác nhận hủy',
  keep: 'Không hủy',
  scope: 'Áp dụng cho',
  scopeThis: 'Lần này',
  scopeAll: 'Mọi lần',
  rsvp: 'Trả lời',
  partial: 'Đã lưu, nhưng gửi lời mời lỗi',
  resend: 'Gửi lại',
  actionError: 'Không thực hiện được. Hãy thử lại.',
} as const;

export const actionErrorText = (error: unknown): string =>
  (error instanceof CalendarActionError ? error.text : undefined) ?? eventActionStrings.actionError;

// SPEC-8/R-13: sự kiện lặp chọn "lần này" hay "mọi lần".
export function ScopeChoice({ value, onChange }: { value: Scope; onChange: (scope: Scope) => void }) {
  return (
    <fieldset>
      <legend>{eventActionStrings.scope}</legend>
      {(['this', 'all'] as const).map((scope) => (
        <label key={scope}>
          <input type="radio" name="cal-scope" checked={value === scope} onChange={() => onChange(scope)} />
          {scope === 'this' ? eventActionStrings.scopeThis : eventActionStrings.scopeAll}
        </label>
      ))}
    </fieldset>
  );
}

// SPEC-8/R-18: kết quả một phần khác thành công; Gửi lại khóa trong lúc gửi, gửi lại vẫn lỗi thì giữ thông báo và nút.
export function PartialResult({ eventId, onResent }: { eventId: string; onResent: () => void }) {
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const resend = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      const { outcome } = await resendEvent(eventId);
      if (outcome !== 'partial') onResent();
    } catch {
      // Giữ thông báo kết quả một phần và nút Gửi lại.
    } finally {
      busy.current = false;
      setSending(false);
    }
  };
  return (
    <div role="alert" className="ui-error-banner">
      <p>{eventActionStrings.partial}</p>
      <Button onClick={() => void resend()} disabled={sending}>
        {eventActionStrings.resend}
      </Button>
    </div>
  );
}

interface CancelDialogProps {
  eventId: string;
  guestCount: number;
  address: string;
  recurring: boolean;
  onClose: () => void;
  onCancelled: (partial: boolean) => void;
}

// SPEC-8/R-06, X-01: hủy cần xác nhận, nêu số khách sẽ được báo và địa chỉ gửi; chỉ nút xác nhận gọi API-05.
export function CancelDialog({ eventId, guestCount, address, recurring, onClose, onCancelled }: CancelDialogProps) {
  const [scope, setScope] = useState<Scope>('all');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setError(null);
    setPending(true);
    try {
      const { outcome } = await cancelEvent(eventId, scope);
      onCancelled(outcome === 'partial');
    } catch (failure) {
      setError(actionErrorText(failure));
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="cal-cancel-title" className="dialog-box">
        <h2 id="cal-cancel-title">{eventActionStrings.cancelTitle}</h2>
        <p>{eventActionStrings.cancelQuestion(guestCount, address)}</p>
        {recurring && <ScopeChoice value={scope} onChange={setScope} />}
        {error !== null && <ErrorBanner message={error} />}
        <div className="admin-form-actions">
          <Button onClick={onClose}>{eventActionStrings.keep}</Button>
          <Button className="dialog-confirm" disabled={pending} onClick={() => void confirm()}>
            {eventActionStrings.confirmCancel}
          </Button>
        </div>
      </div>
    </div>
  );
}

const RSVP: { value: RsvpResponse; label: string }[] = [
  { value: 'accepted', label: 'Yes' },
  { value: 'tentative', label: 'Maybe' },
  { value: 'declined', label: 'No' },
];

// SPEC-8/R-12, F-04: chỉ hiện khi alias là khách và không phải người tổ chức (nơi gọi quyết định); câu trả lời chỉ đổi sau khi server đọc lại.
export function RsvpButtons({ eventId, initial }: { eventId: string; initial: string | null }) {
  const [mine, setMine] = useState<string | null>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const answer = async (value: RsvpResponse) => {
    setError(null);
    setPending(true);
    try {
      const result = await rsvpEvent(eventId, value);
      setMine(result.myResponse);
      setPartial(result.outcome === 'partial');
    } catch (failure) {
      setError(actionErrorText(failure));
    } finally {
      setPending(false);
    }
  };
  return (
    <div role="group" aria-label={eventActionStrings.rsvp}>
      {RSVP.map(({ value, label }) => (
        <Button key={value} aria-pressed={mine === value} disabled={pending} onClick={() => void answer(value)}>
          {label}
        </Button>
      ))}
      {error !== null && <ErrorBanner message={error} />}
      {partial && <PartialResult eventId={eventId} onResent={() => setPartial(false)} />}
    </div>
  );
}
