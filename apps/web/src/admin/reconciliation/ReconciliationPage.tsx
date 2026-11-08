import { useStrings } from '../../i18n';

// PLAN-7/TK-11, SPEC-6/R-01: trang tạm, tiêu đề bằng chữ của mục menu; nội dung do task màn hình của PLAN-7.
export function ReconciliationPage() {
  return (
    <main>
      <h1>{useStrings().admin.reconciliationLink}</h1>
    </main>
  );
}
