import createDOMPurify from 'dompurify';
import { resolveLink } from './drive-link';

// SPEC-3/R-22, DSN-1/RZ-91: lần làm sạch thứ hai ở trình duyệt (lần đầu ở server, DSN-1/RZ-66). DOMPurify với danh sách cho phép cùng cỡ
// với server: không script, style, frame, object, form, SVG, ảnh; không thuộc tính nào ngoài href của link; scheme chỉ http, https, mailto.
const ALLOWED_TAGS = [
  'a', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p', 'pre', 's', 'strike',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
];

const purify = createDOMPurify(window);

// Sau khi DOMPurify đã kiểm thuộc tính: link nào qua được resolveLink thì mở tab mới an toàn (link Drive thì vào trình xem của app, cùng tab),
// link bị chặn mất href nên chỉ còn chữ. target và rel do thư đặt không nằm trong danh sách cho phép nên không bao giờ tới đây.
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName !== 'A') {
    node.removeAttribute('href');
    return;
  }
  const target = resolveLink(node.getAttribute('href') ?? '');
  if (target.kind === 'blocked') {
    node.removeAttribute('href');
  } else if (target.kind === 'drive') {
    node.setAttribute('href', target.href);
  } else {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

export function renderSafeHtml(html: string): string {
  return purify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
    ALLOW_UNKNOWN_PROTOCOLS: false,
  });
}
