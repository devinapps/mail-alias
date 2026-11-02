import { strings } from '../i18n/vi';
import './reset-notices.css';
import type { ResetNotice } from './session-store';

// SPEC-1/R-15: mọi lần admin đặt lại mật khẩu trong 30 ngày hiện ở mỗi lần đăng nhập; câu do máy chủ dựng theo múi giờ công ty. Không có nút đóng,
// và không có endpoint nào để đóng (DSN-1/RZ-14): thông báo chỉ hết khi quá 30 ngày.
export function ResetNotices({ notices }: { notices: readonly ResetNotice[] }) {
  if (notices.length === 0) return null;
  // SPEC-7/R-05: khối nền surface-muted ngay dưới thanh phiên, mỗi lần đặt lại một dòng.
  return (
    <section aria-label={strings.resetNotices.label} className="reset-notices">
      <ul>
        {notices.map((notice, index) => (
          <li key={`${notice.at}-${index}`}>{notice.text}</li>
        ))}
      </ul>
    </section>
  );
}
