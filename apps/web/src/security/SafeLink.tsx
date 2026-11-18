import type { ReactNode } from 'react';
import { safeHref, safeImageSrc } from './safe-url';

// SPEC-4/R-15, DSN-1/RZ-91: link chỉ nhận http, https, mailto; địa chỉ khác thì chỉ còn chữ, không có href nên không bấm được.
export function SafeLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const safe = safeHref(href);
  if (safe === undefined) return <span>{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

// Ảnh chỉ nhận http, https; "javascript:", "data:" và mọi scheme khác không tạo phần tử img nên không được tải.
export function SafeImage({ src, alt }: { src: string; alt: string }) {
  const safe = safeImageSrc(src);
  if (safe === undefined) return null;
  return <img src={safe} alt={alt} />;
}
