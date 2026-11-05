import sanitize from 'sanitize-html';
import { normalizeHtml } from './html-normalize';

// SPEC-3/R-22, DSN-1/RZ-66: làm sạch HTML của thư ở server bằng danh sách cho phép (sanitize-html, chạy trên Node không cần trình duyệt).
// Chỉ phần tử vô hại (đoạn, tiêu đề, danh sách, bảng, nhấn mạnh, link) và chỉ thuộc tính href, target, rel của link còn lại: không có ảnh (nên
// không có ảnh từ xa), không style, class, id hay thuộc tính event nào.
const ALLOWED_TAGS = [
  'a', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p', 'pre', 's', 'strike',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
];

// Phần tử bị gỡ kèm cả nội dung (script, style, frame, object, form control, svg, math, mẫu...): chữ bên trong không bao giờ lọt ra làm văn bản.
// Phần tử khác không được phép (span, font, form...) chỉ bị bỏ thẻ, chữ còn lại dạng văn bản.
const DISCARD_WITH_CONTENT = [
  'script', 'style', 'textarea', 'option', 'select', 'iframe', 'frame', 'frameset', 'noframes', 'object', 'embed', 'applet', 'svg', 'math', 'noscript',
  'template', 'head', 'title', 'xmp', 'plaintext',
];

const NESTING_LIMIT = 100;
// Link chỉ giữ http, https hoặc mailto, ghi đúng như thư viết (đã bỏ khoảng trắng hai đầu): "java<TAB>script:", "data:", link tương đối hay
// giao thức tương đối đều không khớp, nên thẻ a bị bỏ và chữ của link hiện dạng văn bản.
const SAFE_HREF = /^(?:https?:|mailto:)/i;
const LINK_ATTRIBUTES = { target: '_blank', rel: 'noopener noreferrer' };

// SPEC-3/R-22 (1.0.0, SRC-45#L20), DSN-1/RZ-66: ảnh nguồn từ xa (http, https hay giao thức tương đối) được thay bằng chữ alt đã cắt dấu cách,
// đã thoát ký tự HTML; không có alt thì không để lại gì. Ảnh khác (cid:, data:) vẫn bị gỡ như mọi phần tử không được phép.
const REMOTE_IMG = /<img\b[^>]*>/gi;
const ATTRIBUTE = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decodeEntities = (text: string): string =>
  text.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function remoteImagesToAlt(html: string): string {
  return html.replace(REMOTE_IMG, (tag) => {
    const value = (name: string): string | undefined => {
      const match = ATTRIBUTE(name).exec(tag);
      return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
    };
    const src = (value('src') ?? '').trim();
    if (!/^(?:https?:)?\/\//i.test(src)) return tag;
    return escapeText(decodeEntities(value('alt') ?? '').trim());
  });
}

export function sanitizeHtml(html: string): string {
  return sanitize(remoteImagesToAlt(normalizeHtml(html)), {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    // Thư lồng hàng chục nghìn thẻ làm sanitize-html chạy bậc hai theo độ sâu (hàng chục giây): quá 100 tầng thì bỏ thẻ, giữ chữ.
    nestingLimit: NESTING_LIMIT,
    nonTextTags: DISCARD_WITH_CONTENT,
    transformTags: {
      // target và rel do thư đặt bị ghi đè; link không an toàn mất href rồi bị bỏ thẻ ở exclusiveFilter.
      a: (_tag, attributes) => {
        const href = attributes.href?.trim() ?? '';
        return { tagName: 'a', attribs: SAFE_HREF.test(href) ? { href, ...LINK_ATTRIBUTES } : {} };
      },
    },
    // Thẻ a không còn href: bỏ thẻ, giữ chữ (không đổi tên thẻ sang phần tử khác vì sanitize-html ghép sai thẻ đóng khi tên thẻ bị đổi).
    exclusiveFilter: (frame) => (frame.tag === 'a' && !frame.attribs.href ? 'excludeTag' : false),
  });
}
