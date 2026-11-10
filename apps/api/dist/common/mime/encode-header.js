"use strict";
// SPEC-4/R-08, SPEC-4/AC-55, DSN-1/RZ-95: mã hóa header thư gửi đi theo RFC 2047, UTF-8 từ đầu tới cuối.
// Cùng thuật toán với mail/mime-builder.ts để hai nơi không lệch nhau.
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeHeaderValue = exports.CRLF = void 0;
exports.foldHeader = foldHeader;
exports.encodeWords = encodeWords;
exports.encodeTextHeader = encodeTextHeader;
exports.encodeAddressHeader = encodeAddressHeader;
exports.encodeAddressList = encodeAddressList;
exports.CRLF = '\r\n';
// SPEC-3/T-08: U+0000..U+001F, U+007F..U+009F, U+2028, U+2029. Bỏ CR, LF và mọi ký tự điều khiển nên một giá trị không thể sinh thêm dòng header.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const SOFT_LIMIT = 76;
const WORD_BYTES = 45; // =?UTF-8?B?...?= tối đa 75 ký tự: 63 ký tự base64 = 45 byte.
const sanitizeHeaderValue = (value) => value.replace(CONTROL, '');
exports.sanitizeHeaderValue = sanitizeHeaderValue;
// Gấp header: mỗi token không bị cắt, dòng nối tiếp bắt đầu bằng một khoảng trắng, dòng dưới 76 ký tự khi có thể.
function foldHeader(name, tokens) {
    const lines = [];
    let line = `${name}:`;
    for (const token of tokens) {
        if (line.length + 1 + token.length > SOFT_LIMIT && line.trim().length > name.length + 1) {
            lines.push(line);
            line = ` ${token}`;
        }
        else
            line += ` ${token}`;
    }
    lines.push(line);
    return lines.join(exports.CRLF);
}
// RFC 2047: các encoded-word UTF-8 base64, cắt theo ký tự để không tách một chuỗi UTF-8.
function encodeWords(text) {
    const words = [];
    let chunk = '';
    for (const char of text) {
        if (chunk !== '' && Buffer.byteLength(chunk + char) > WORD_BYTES) {
            words.push(chunk);
            chunk = '';
        }
        chunk += char;
    }
    if (chunk !== '')
        words.push(chunk);
    return words.map((word) => `=?UTF-8?B?${Buffer.from(word, 'utf8').toString('base64')}?=`);
}
const isAscii = (text) => /^[\x20-\x7e]*$/.test(text);
const isPlainText = (text) => isAscii(text) && !text.split(' ').some((token) => token.length > 70);
// Header văn bản tự do (Subject...): ASCII giữ nguyên, còn lại thành encoded-word.
function encodeTextHeader(name, value) {
    const text = (0, exports.sanitizeHeaderValue)(value);
    return foldHeader(name, isPlainText(text) ? text.split(' ').filter((t) => t !== '') : encodeWords(text));
}
// Header địa chỉ một người (From...): tên hiển thị ASCII đặt thẳng hoặc quoted-string, ngoài ASCII thành encoded-word.
function encodeAddressHeader(name, displayName, address) {
    const display = (0, exports.sanitizeHeaderValue)(displayName).trim();
    const addr = `<${(0, exports.sanitizeHeaderValue)(address)}>`;
    if (display === '')
        return foldHeader(name, [addr]);
    if (!isAscii(display))
        return foldHeader(name, [...encodeWords(display), addr]);
    const phrase = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]*$/.test(display) ? display : `"${display.replace(/[\\"]/g, '\\$&')}"`;
    return foldHeader(name, [...phrase.split(' ').filter((t) => t !== ''), addr]);
}
// Danh sách địa chỉ (To, Cc, Bcc), phân cách bằng dấu phẩy.
function encodeAddressList(name, addresses) {
    return foldHeader(name, addresses.map((address, index) => `${(0, exports.sanitizeHeaderValue)(address)}${index < addresses.length - 1 ? ',' : ''}`));
}
