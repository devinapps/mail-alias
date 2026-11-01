import { useId } from 'react';
import { composeStrings } from './compose-state';

interface RecipientFieldProps {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}

// SPEC-3/R-10, R-12: ô người nhận (To, Cc, Bcc), nhiều địa chỉ ngăn cách bằng dấu phẩy; ô sai được tô báo lỗi (aria-invalid) kèm câu nêu lý do.
export function RecipientField({ label, value, error, onChange }: RecipientFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        autoComplete="off"
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : errorId}
        placeholder={composeStrings.hint}
        style={error === undefined ? undefined : { borderColor: 'red' }}
        onChange={(event) => onChange(event.target.value)}
      />
      {error !== undefined && (
        <p id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
