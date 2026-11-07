import { useStrings } from '../i18n';
import './reset-notices.css';
import type { ResetNotice } from './session-store';

// SPEC-1/R-15: máy chủ trả các lần đặt lại alias chưa được báo (mỗi lần báo 1 lần); câu do máy chủ dựng theo múi giờ công ty. Không có nút đóng
// và không có endpoint nào để đóng. SPEC-7/AC-19: không có thông báo thì không có khối.
export function ResetNotices({ notices }: { notices: readonly ResetNotice[] }) {
  const strings = useStrings();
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
