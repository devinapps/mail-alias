import { useStrings } from '../../i18n';

// PLAN-7/TK-11, SPEC-6/R-01: trang tạm, tiêu đề bằng chữ của mục menu; nội dung do task màn hình của PLAN-7.
export function AnnouncementsPage() {
  return (
    <main>
      <h1>{useStrings().admin.announcementsLink}</h1>
    </main>
  );
}
