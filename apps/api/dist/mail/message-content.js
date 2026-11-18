"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isAttachment = void 0;
exports.selectContent = selectContent;
const html_sanitizer_1 = require("./html-sanitizer");
// Part là đính kèm khi có tên tệp hoặc attachmentId, ở mọi độ sâu của cấu trúc (SPEC-3/R-20); nội dung của nó không bao giờ thành nội dung thư.
const isAttachment = (part) => (part.filename ?? '') !== '' || (part.body?.attachmentId ?? '') !== '';
exports.isAttachment = isAttachment;
// Giải mã theo charset khai báo ở header Content-Type của part; thiếu hay không nhận ra thì UTF-8.
function decode(part, data) {
    const bytes = Buffer.from(data, 'base64url');
    const contentType = part.headers?.find((header) => header.name.toLowerCase() === 'content-type')?.value ?? '';
    const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType)?.[1];
    if (charset) {
        try {
            return new TextDecoder(charset).decode(bytes);
        }
        catch {
            // Nhãn charset không có thật: rơi xuống UTF-8.
        }
    }
    return bytes.toString('utf8');
}
// Duyệt đệ quy theo thứ tự thư, bỏ qua đính kèm (cả cây con của nó), trả kết quả đầu tiên `pick` chấp nhận.
function find(part, mimeType, pick) {
    if ((0, exports.isAttachment)(part))
        return undefined;
    if ((part.mimeType ?? '').toLowerCase() === mimeType && part.body?.data !== undefined) {
        const picked = pick(decode(part, part.body.data));
        if (picked !== undefined)
            return picked;
    }
    for (const child of part.parts ?? []) {
        const found = find(child, mimeType, pick);
        if (found !== undefined)
            return found;
    }
    return undefined;
}
// Văn bản thuần rỗng hay chỉ có ký tự trắng tính là không có (SPEC-3/R-21): trim() phủ dấu cách, tab, xuống dòng và dấu cách không ngắt.
const nonBlank = (text) => (text.trim() === '' ? undefined : text);
// HTML đã làm sạch mà không còn chữ nào (chỉ ảnh, script...) cũng tính là không có, để thư không hiện trắng khi snippet còn.
const cleanHtml = (raw) => {
    const clean = (0, html_sanitizer_1.sanitizeHtml)(raw);
    return clean.replace(/<[^>]*>/g, '').trim() === '' ? undefined : clean;
};
// Bảng quyết định R-21: văn bản thuần ở bất kỳ đâu trong cấu trúc, rồi HTML đã làm sạch, rồi snippet của Google.
function selectContent(message) {
    const payload = message.payload;
    const text = payload ? find(payload, 'text/plain', nonBlank) : undefined;
    if (text !== undefined)
        return { contentType: 'text', content: text };
    const html = payload ? find(payload, 'text/html', cleanHtml) : undefined;
    if (html !== undefined)
        return { contentType: 'html', content: html };
    return { contentType: 'text', content: message.snippet ?? '' };
}
