import { useState } from 'react';
import { type ApiFailure, setHubCapacity } from '../api';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';

interface Props {
  hub: { id: string; address: string; capacity: number };
  onClose: () => void;
  onSaved: () => void;
}

// SPEC-6/R-17, DM-03: chỉ chuỗi chữ số thuần, giá trị 1..30 và khác sức chứa hiện tại.
const parse = (value: string, current: number): number | undefined => {
  if (!/^[0-9]+$/.test(value)) return undefined;
  const capacity = Number(value);
  return capacity >= 1 && capacity <= 30 && capacity !== current ? capacity : undefined;
};

// SPEC-6/R-17: popup "Sửa sức chứa"; INVALID_CAPACITY → UI-30, lỗi khác → UI-55; lưu xong thì đóng và trang tải lại.
export function CapacityDialog({ hub, onClose, onSaved }: Props) {
  const strings = useStrings().admin;
  const text = strings.hubs.capacity;
  const [value, setValue] = useState(String(hub.capacity));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const capacity = parse(value, hub.capacity);

  const save = async () => {
    if (capacity === undefined) return;
    setPending(true);
    setError(undefined);
    try {
      await setHubCapacity(hub.id, capacity);
      onSaved();
    } catch (failure) {
      const { status, code } = failure as ApiFailure;
      // 401 do apiFetch xử lý.
      if (status !== 401) setError(code === 'INVALID_CAPACITY' ? text.invalid : strings.common.unexpected);
      setPending(false);
    }
  };

  return (
    <div className="hub-dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby={`hub-capacity-${hub.id}`} className="hub-dialog">
        <h2 id={`hub-capacity-${hub.id}`}>{text.title}</h2>
        <p>{hub.address}</p>
        <div className="hubs-add">
          <label>
            {text.label}
            <input inputMode="numeric" value={value} onChange={(event) => setValue(event.target.value)} />
          </label>
        </div>
        <p>{text.hint}</p>
        {error !== undefined && (
          <p role="alert" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}
        <div className="hub-dialog-actions">
          <Button variant="primary" disabled={capacity === undefined || pending} onClick={() => void save()}>
            {text.save}
          </Button>
          <Button onClick={onClose}>{text.cancel}</Button>
        </div>
      </div>
    </div>
  );
}
