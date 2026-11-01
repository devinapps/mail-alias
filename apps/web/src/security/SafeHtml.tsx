import { useMemo } from 'react';
import { renderSafeHtml } from '../mail/html-render';

// SPEC-4/R-15, DSN-1/RZ-91: HTML (thân thư) qua DOMPurify với danh sách thẻ cho phép của html-render (dùng lại, không lặp cấu hình).
export function SafeHtml({ html }: { html: string }) {
  const clean = useMemo(() => renderSafeHtml(html), [html]);
  return <div dangerouslySetInnerHTML={{ __html: clean }} />;
}
