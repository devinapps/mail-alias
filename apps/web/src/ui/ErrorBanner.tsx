import { Button } from './Button';
import './ui.css';

// Nút Thử lại luôn đi kèm nhãn: có onRetry thì bắt buộc retryLabel, không thì không có nút.
type ErrorBannerProps = { message: string } & ({ onRetry?: undefined; retryLabel?: undefined } | { onRetry: () => void; retryLabel: string });

// SPEC-5/R-02: banner lỗi đặt trên danh sách; nút Thử lại chỉ hiện khi có onRetry.
export function ErrorBanner({ message, retryLabel, onRetry }: ErrorBannerProps) {
  return (
    <div role="alert" className="ui-error-banner">
      <p>{message}</p>
      {onRetry !== undefined && <Button onClick={onRetry}>{retryLabel}</Button>}
    </div>
  );
}
