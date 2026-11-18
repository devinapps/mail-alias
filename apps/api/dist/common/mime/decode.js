"use strict";
// SPEC-4/AC-55, SPEC-4/AC-87: giải mã ngược của encode-header và encode-filename (RFC 2047, RFC 2231).
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseHeaderBlock = parseHeaderBlock;
exports.decodeEncodedWords = decodeEncodedWords;
exports.decodeFilename = decodeFilename;
// Gỡ gấp dòng: dòng bắt đầu bằng khoảng trắng nối vào header trước.
function parseHeaderBlock(block) {
    const headers = [];
    for (const line of block.split(/\r?\n/)) {
        if (/^[ \t]/.test(line) && headers.length > 0)
            headers[headers.length - 1].value += line;
        else if (line.includes(':'))
            headers.push({ name: line.slice(0, line.indexOf(':')), value: line.slice(line.indexOf(':') + 1).trim() });
    }
    return headers;
}
const WORD = /=\?([A-Za-z0-9_-]+)\?([BbQq])\?([^?]*)\?=/g;
function decodeWord(charset, encoding, text) {
    const bytes = encoding.toUpperCase() === 'B'
        ? Buffer.from(text, 'base64')
        : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');
    try {
        return new TextDecoder(charset.toLowerCase()).decode(bytes);
    }
    catch {
        return bytes.toString('utf8');
    }
}
// RFC 2047 mục 6.2: khoảng trắng giữa hai encoded-word liền nhau bị bỏ.
function decodeEncodedWords(value) {
    return value.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?[^?]+\?[BbQq]\?[^?]*\?=)/g, '$1').replace(WORD, (_m, charset, enc, text) => decodeWord(charset, enc, text));
}
// Tách tham số `;name=value` (value có thể là quoted-string).
function parseParams(value) {
    const params = new Map();
    const re = /;\s*([^\s=;]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;\s]*)/g;
    for (const m of value.matchAll(re)) {
        const raw = m[2];
        params.set(m[1].toLowerCase(), raw.startsWith('"') ? raw.slice(1, -1).replace(/\\(.)/g, '$1') : raw);
    }
    return params;
}
// Tên tệp từ giá trị Content-Disposition (hay Content-Type): filename*N* theo RFC 2231 ưu tiên, rồi filename.
function decodeFilename(headerValue) {
    const params = parseParams(headerValue);
    const single = params.get('filename*');
    const chunks = [];
    for (let i = 0; params.has(`filename*${i}*`) || params.has(`filename*${i}`); i++) {
        const encoded = params.has(`filename*${i}*`);
        chunks.push(encoded ? params.get(`filename*${i}*`) : encodeURIComponent(params.get(`filename*${i}`)));
    }
    const joined = single ?? (chunks.length > 0 ? chunks.join('') : undefined);
    if (joined === undefined) {
        const plain = params.get('filename');
        return plain === undefined ? undefined : decodeEncodedWords(plain);
    }
    const quote = joined.match(/^([^']*)'[^']*'(.*)$/s);
    const charset = quote === null ? 'utf-8' : quote[1] || 'utf-8';
    const body = quote === null ? joined : quote[2];
    const bytes = Buffer.from(body.replace(/%([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');
    try {
        return new TextDecoder(charset.toLowerCase()).decode(bytes);
    }
    catch {
        return bytes.toString('utf8');
    }
}
