"use strict";
// SPEC-3/R-23, DSN-1/RZ-67: chạy TRƯỚC khi làm sạch. Đổi inline style đậm, nghiêng, gạch chân, gạch ngang thành thẻ tương ứng (vì phép làm sạch gỡ mọi
// style) và chuẩn hóa xuống dòng trong mã HTML thành dấu cách (xuống dòng trong mã không phải dòng trống; phần tử khối mới bắt đầu dòng mới).
//
// Đây chỉ là bước giữ định dạng, không phải ranh giới an toàn: chỉ thêm thẻ cố định và đổi ký tự xuống dòng, mọi thứ khác đi nguyên vẹn cho
// html-sanitizer.ts xử lý; HTML hỏng chỉ làm mất định dạng chứ không mở lối nào. Bộ quét tuyến tính (không regex lồng) để thư độc hại không gây tốn CPU.
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeHtml = normalizeHtml;
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const LINE_BREAK = /\r\n|\r|\n/g;
// Thứ tự lồng cố định: đậm, nghiêng, gạch chân, gạch ngang.
function emphasisOf(style) {
    let bold = false;
    let italic = false;
    let underline = false;
    let strike = false;
    let plainWeight = false;
    for (const declaration of style.split(';')) {
        const colon = declaration.indexOf(':');
        if (colon < 0)
            continue;
        const name = declaration.slice(0, colon).trim().toLowerCase();
        const value = declaration.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase();
        if (name === 'font-weight') {
            bold = value === 'bold' || value === 'bolder' || (/^\d+$/.test(value) && Number(value) >= 600);
            plainWeight = value === 'normal' || value === 'lighter' || (/^\d+$/.test(value) && Number(value) < 600);
        }
        else if (name === 'font-style')
            italic = value.startsWith('italic') || value.startsWith('oblique');
        else if (name === 'text-decoration' || name === 'text-decoration-line') {
            underline = value.includes('underline');
            strike = value.includes('line-through');
        }
    }
    const tags = [bold && 'strong', italic && 'em', underline && 'u', strike && 's'].filter((tag) => tag !== false);
    return { open: tags.map((tag) => `<${tag}>`).join(''), close: [...tags].reverse().map((tag) => `</${tag}>`).join(''), plainWeight };
}
const styleOf = (attributes) => {
    const match = /(?:^|[\s"'/])style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
    return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
};
// Bộ phân tích HTML của thư viện làm sạch tốn thời gian bậc hai theo độ sâu lồng (mỗi thẻ mở dồn cả ngăn xếp): thư lồng hàng chục nghìn thẻ chưa đóng
// treo CPU hàng chục giây. Thư lồng quá ngưỡng này (hàng trăm tầng, vượt xa thư thật) bị hạ xuống văn bản không thẻ để vẫn đọc được mà không tốn CPU.
const MAX_DEPTH = 500;
// Giữ lại chữ, bỏ mọi thẻ (từ "<" tới ">" gần nhất) nên đầu ra không còn dấu "<" nào.
function textOnly(html) {
    const out = [];
    let i = 0;
    while (i < html.length) {
        const next = html.indexOf('<', i);
        const end = next < 0 ? html.length : next;
        out.push(html.slice(i, end).replace(LINE_BREAK, ' '));
        if (next < 0)
            break;
        const tagEnd = html.indexOf('>', next);
        if (tagEnd < 0) {
            out.push(' ');
            break;
        }
        out.push(' ');
        i = tagEnd + 1;
    }
    return out.join('');
}
function normalizeHtml(html) {
    const out = [];
    // Ngăn xếp phần tử đang mở, kèm vị trí của từng tên để ghép thẻ đóng trong thời gian tuyến tính.
    const stack = [];
    const positions = new Map();
    let preDepth = 0;
    let i = 0;
    while (i < html.length) {
        if (html[i] !== '<') {
            const next = html.indexOf('<', i);
            const end = next < 0 ? html.length : next;
            const text = html.slice(i, end);
            out.push(preDepth > 0 ? text : text.replace(LINE_BREAK, ' '));
            i = end;
            continue;
        }
        if (html.startsWith('<!--', i)) {
            const end = html.indexOf('-->', i + 4);
            const stop = end < 0 ? html.length : end + 3;
            out.push(html.slice(i, stop));
            i = stop;
            continue;
        }
        const closing = html[i + 1] === '/';
        let cursor = i + (closing ? 2 : 1);
        const nameStart = cursor;
        while (cursor < html.length && /[A-Za-z0-9:-]/.test(html[cursor]))
            cursor++;
        if (cursor === nameStart || !/[A-Za-z]/.test(html[nameStart])) {
            out.push('<');
            i++;
            continue;
        }
        const name = html.slice(nameStart, cursor).toLowerCase();
        // Quét tới dấu ">" kết thúc thẻ, bỏ qua ">" trong giá trị có nháy. Nháy không đóng hay thiếu ">" nuốt hết phần còn lại (như trình duyệt): giữ nguyên.
        let end = -1;
        while (cursor < html.length) {
            const c = html[cursor];
            if (c === '>') {
                end = cursor;
                break;
            }
            if (c === '"' || c === "'") {
                const quoteEnd = html.indexOf(c, cursor + 1);
                if (quoteEnd < 0)
                    break;
                cursor = quoteEnd;
            }
            cursor++;
        }
        if (end < 0) {
            out.push(html.slice(i));
            break;
        }
        const tag = html.slice(i, end + 1);
        if (closing) {
            const where = positions.get(name);
            if (where && where.length > 0) {
                const target = where[where.length - 1];
                let dropped = false;
                while (stack.length > target) {
                    const frame = stack.pop();
                    positions.get(frame.name).pop();
                    out.push(frame.close);
                    // Khung cuối cùng bị lấy ra là khung của chính thẻ đóng này.
                    dropped = frame.dropped;
                }
                if (!dropped)
                    out.push(tag);
            }
            else {
                out.push(tag);
            }
            if (name === 'pre')
                preDepth = Math.max(0, preDepth - 1);
        }
        else {
            if (name === 'pre')
                preDepth++;
            if (!VOID_TAGS.has(name)) {
                const emphasis = emphasisOf(styleOf(html.slice(nameStart + name.length, end)));
                const dropped = (name === 'b' || name === 'strong') && emphasis.plainWeight;
                if (!dropped)
                    out.push(tag);
                out.push(emphasis.open);
                stack.push({ name, close: emphasis.close, dropped });
                if (stack.length > MAX_DEPTH)
                    return textOnly(html);
                const where = positions.get(name);
                if (where)
                    where.push(stack.length - 1);
                else
                    positions.set(name, [stack.length - 1]);
            }
            else {
                out.push(tag);
            }
        }
        i = end + 1;
    }
    for (let index = stack.length - 1; index >= 0; index--)
        out.push(stack[index].close);
    return out.join('');
}
