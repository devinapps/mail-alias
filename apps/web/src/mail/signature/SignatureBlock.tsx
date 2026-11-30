import createDOMPurify from 'dompurify';
import { strings } from '../../i18n/vi';
import './signature.css';

const t = strings.signature;

// SPEC-3/R-34, DSN-1/RZ-102, RZ-104: lần lọc thứ hai ở trình duyệt, cùng allowlist với server (danh sách phần tử của RZ-66 cộng span màu `#rrggbb`,
// link tel: và ảnh logo của chính alias). Không bao giờ gán HTML chưa qua hàm này vào trang.
const ALLOWED_TAGS = [
  'a', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p', 'pre', 's', 'strike',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'span', 'img',
];
const COLOR_STYLE = /^color:\s*#[0-9a-f]{6};?$/i;
const LOGO_SRC = /^\/api\/mail\/signature\/logo\/[0-9a-f]{64}$/;

const purify = createDOMPurify(window);
purify.addHook('afterSanitizeAttributes', (node) => {
  const name = node.nodeName;
  if (name === 'SPAN') {
    const style = node.getAttribute('style');
    if (style !== null && !COLOR_STYLE.test(style.trim())) node.removeAttribute('style');
  } else if (name === 'IMG') {
    // Ảnh không phải logo của alias bị bỏ hẳn (server đã đổi thành chữ alt).
    if (!LOGO_SRC.test(node.getAttribute('src') ?? '')) node.remove();
  } else if (name === 'A') {
    if (node.hasAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  } else {
    node.removeAttribute('href');
  }
});

export function renderSignatureHtml(html: string): string {
  return purify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'style', 'src', 'alt'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|\/api\/mail\/signature\/logo\/)/i,
    ALLOW_UNKNOWN_PROTOCOLS: false,
  });
}

interface SignatureBlockProps {
  // HTML đã lọc ở server (DSN-1/API-100).
  html: string;
  onEdit: () => void;
  onRemove: () => void;
}

// SPEC-3/R-36, SRC-139: khối chữ ký xem trước, không sửa trực tiếp; nút Sửa và Gỡ khỏi thư này.
export function SignatureBlock({ html, onEdit, onRemove }: SignatureBlockProps) {
  return (
    <section className="signature-block" aria-label={t.previewLabel}>
      <div className="signature-preview" data-testid="signature-preview" dangerouslySetInnerHTML={{ __html: renderSignatureHtml(html) }} />
      <div className="signature-block-actions">
        <button type="button" className="signature-action" onClick={onEdit}>
          {t.edit}
        </button>
        <button type="button" className="signature-action" onClick={onRemove}>
          {t.removeFromMessage}
        </button>
      </div>
    </section>
  );
}
