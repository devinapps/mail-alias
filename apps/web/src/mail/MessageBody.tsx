import { Fragment, useMemo } from 'react';
import { resolveLink } from './drive-link';
import { renderSafeHtml } from './html-render';
import { linkify } from './linkify';

export type ContentType = 'text' | 'html';

// SPEC-3/R-21, R-22, R-23: nội dung thư. 'html' (đã làm sạch ở server) qua DOMPurify lần hai rồi mới dựng thành thẻ; mọi thứ khác là văn bản thuần,
// React tự thoát ký tự và chỉ địa chỉ http, https thành link.
export function MessageBody({ content, contentType }: { content: string; contentType: ContentType }) {
  const html = useMemo(() => (contentType === 'html' ? renderSafeHtml(content) : undefined), [content, contentType]);
  if (html !== undefined) return <div data-testid="content" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <div data-testid="content" style={{ whiteSpace: 'pre-wrap' }}>
      {linkify(content).map((part, index) => {
        const target = part.href === undefined ? undefined : resolveLink(part.href);
        if (target === undefined || target.kind === 'blocked') return <Fragment key={index}>{part.text}</Fragment>;
        return target.kind === 'drive' ? (
          <a key={index} href={target.href}>
            {part.text}
          </a>
        ) : (
          <a key={index} href={target.href} target="_blank" rel="noopener noreferrer">
            {part.text}
          </a>
        );
      })}
    </div>
  );
}
