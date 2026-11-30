import sanitize from 'sanitize-html';
import { normalizeHtml } from '../html-normalize';
import { logoPath } from './logo';

// SPEC-3/R-34, DSN-1/RZ-102: làm sạch HTML chữ ký = allowlist của RZ-66 (html-sanitizer.ts, bản sao danh sách phần tử vì sanitizeHtml của thư không đổi hành vi)
// cộng ba ngoại lệ: màu chữ xuất duy nhất `<span style="color:#rrggbb">`, link tel:, và ảnh logo của chính alias; ảnh khác thành chữ alt.
const ALLOWED_TAGS = [
  'a', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p', 'pre', 's', 'strike',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
];
const KNOWN_TAGS = new Set([...ALLOWED_TAGS, 'span', 'font', 'img']);
const DISCARD_WITH_CONTENT = [
  'script', 'style', 'textarea', 'option', 'select', 'iframe', 'frame', 'frameset', 'noframes', 'object', 'embed', 'applet', 'svg', 'math', 'noscript',
  'template', 'head', 'title', 'xmp', 'plaintext',
];
const NESTING_LIMIT = 100;
const SAFE_HREF = /^(?:https?:|mailto:|tel:)/i;
const LINK_ATTRIBUTES = { target: '_blank', rel: 'noopener noreferrer' };

// Màu tên CSS (CSS Color 4) sang #rrggbb.
const NAMED_COLORS = new Map(
  (
    'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a ' +
    'burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b ' +
    'darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 ' +
    'darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff ' +
    'dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 ' +
    'gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 ' +
    'lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 ' +
    'lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 ' +
    'magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a ' +
    'mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 ' +
    'olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 ' +
    'peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 ' +
    'seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c ' +
    'teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
  )
    .split(' ')
    .reduce<string[][]>((pairs, token, index, all) => (index % 2 === 0 ? [...pairs, [token, all[index + 1]!]] : pairs), [])
    .map(([name, hex]) => [name!, `#${hex}`]),
);
const RGB = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i;

// rgb(), #rgb, #rrggbb và tên màu CSS sang #rrggbb; giá trị khác (var(), expression(), url()...) là null.
export function toHexColor(value: string): string | null {
  const color = value.replace(/!important/i, '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) return `#${color[1]!.repeat(2)}${color[2]!.repeat(2)}${color[3]!.repeat(2)}`;
  const rgb = RGB.exec(color);
  if (rgb) {
    const parts = [rgb[1]!, rgb[2]!, rgb[3]!].map(Number);
    return parts.every((part) => part <= 255) ? `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}` : null;
  }
  return NAMED_COLORS.get(color) ?? null;
}

// Khai báo font-weight, font-style, text-decoration đã được normalizeHtml đổi thành thẻ trước khi lọc nên không tính là bị bỏ.
const HANDLED_BY_NORMALIZE = new Set(['font-weight', 'font-style', 'text-decoration', 'text-decoration-line']);

interface ColorResult {
  color: string | null;
  dropped: boolean;
}

function colorOfStyle(style: string): ColorResult {
  let color: string | null = null;
  let dropped = false;
  for (const declaration of style.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) {
      dropped ||= declaration.trim() !== '';
      continue;
    }
    const name = declaration.slice(0, colon).trim().toLowerCase();
    if (name === 'color') {
      const hex = toHexColor(declaration.slice(colon + 1));
      if (hex === null) dropped = true;
      else color = hex;
    } else if (!HANDLED_BY_NORMALIZE.has(name)) dropped = true;
  }
  return { color, dropped };
}

const ATTRIBUTE = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
const IMG = /<img\b[^>]*>/gi;
const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decodeEntities = (text: string): string =>
  text.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export interface SanitizedSignature {
  html: string;
  stripped: boolean;
}

// logoSha256 là sha256 logo hiện tại của alias trong phiên (null khi chưa có): chỉ img có src đúng nguyên chuỗi logoPath(sha) được giữ.
export function sanitizeSignature(html: string, logoSha256: string | null): SanitizedSignature {
  let stripped = false;
  const logoSrc = logoSha256 === null ? null : logoPath(logoSha256);

  // Ảnh không phải logo của chính alias thành chữ alt (đã cắt dấu cách, đã thoát ký tự HTML); không có alt thì không để lại gì.
  const withoutForeignImages = normalizeHtml(html).replace(IMG, (tag) => {
    const value = (name: string): string | undefined => {
      const match = ATTRIBUTE(name).exec(tag);
      return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
    };
    if (logoSrc !== null && decodeEntities((value('src') ?? '').trim()) === logoSrc) return tag;
    stripped = true;
    return escapeText(decodeEntities(value('alt') ?? '').trim());
  });

  const output = sanitize(withoutForeignImages, {
    allowedTags: [...ALLOWED_TAGS, 'span', 'img'],
    allowedAttributes: { a: ['href', 'target', 'rel'], span: ['style'], img: ['src', 'alt'] },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nestingLimit: NESTING_LIMIT,
    nonTextTags: DISCARD_WITH_CONTENT,
    transformTags: {
      '*': (tagName, attributes) => {
        const tag = tagName.toLowerCase();
        if (!KNOWN_TAGS.has(tag)) {
          stripped = true;
          return { tagName, attribs: attributes };
        }
        if (tag === 'span' || tag === 'font') {
          const fromStyle = colorOfStyle(attributes.style ?? '');
          const fromAttribute = tag === 'font' && attributes.color !== undefined ? toHexColor(attributes.color) : null;
          const extra = Object.keys(attributes).filter((name) => name !== 'style' && !(tag === 'font' && name === 'color'));
          if (fromStyle.dropped || extra.length > 0 || (tag === 'font' && attributes.color !== undefined && fromAttribute === null)) stripped = true;
          const color = fromStyle.color ?? fromAttribute;
          return { tagName: 'span', attribs: color === null ? {} : { style: `color:${color}` } };
        }
        if (tag === 'a') {
          const href = attributes.href?.trim() ?? '';
          const safe = SAFE_HREF.test(href);
          if (!safe || Object.keys(attributes).some((name) => !['href', 'target', 'rel'].includes(name))) stripped = true;
          return { tagName: 'a', attribs: safe ? { href, ...LINK_ATTRIBUTES } : {} };
        }
        if (tag === 'img') {
          if (Object.keys(attributes).some((name) => name !== 'src' && name !== 'alt')) stripped = true;
          return { tagName: 'img', attribs: { ...(attributes.src === undefined ? {} : { src: attributes.src }), ...(attributes.alt === undefined ? {} : { alt: attributes.alt }) } };
        }
        if (Object.keys(attributes).length > 0) stripped = true;
        return { tagName, attribs: {} };
      },
    },
    exclusiveFilter: (frame) => {
      if (frame.tag === 'img') return logoSrc === null || frame.attribs.src !== logoSrc;
      // Thẻ a không còn href và span không còn màu: bỏ thẻ, giữ chữ.
      if ((frame.tag === 'a' && !frame.attribs.href) || (frame.tag === 'span' && !frame.attribs.style)) return 'excludeTag';
      return false;
    },
  });

  // Rỗng: chữ sau lọc chỉ có ký tự trắng (kể cả nbsp) và không có ảnh logo (SPEC-3/R-34).
  const text = output.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160|#xa0);/gi, ' ');
  return { html: /<img\b/i.test(output) || text.trim() !== '' ? output : '', stripped };
}
