"use strict";
// SPEC-3/R-02, DSN-1/RZ-46: một hàm duy nhất tách địa chỉ khỏi header; mọi nơi khác chỉ so bằng sameAddress.
// Parser RFC 5322 viết tay (address-list, mailbox, name-addr, group, comment, quoted-string, domain-literal),
// không LIKE, regex hay includes trên header thô: không có thư viện parser nào trong pnpm-lock.
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeAddress = normalizeAddress;
exports.sameAddress = sameAddress;
exports.parseAddressList = parseAddressList;
exports.extractAddresses = extractAddresses;
const PUNCT = new Set(['<', '>', ',', ':', ';', '@', '.']);
const SPACE = new Set([' ', '\t', '\r', '\n']);
// Ký tự không thuộc atom: specials của RFC 5322 và khoảng trắng; ký tự UTF-8 (RFC 6532) vẫn là atext.
const NOT_ATEXT = new Set(['(', ')', '<', '>', '[', ']', ':', ';', '@', '\\', ',', '.', '"']);
function normalizeAddress(address) {
    return address.trim().toLowerCase();
}
// Đối số là địa chỉ đã qua normalizeAddress hoặc parseAddressList. Không trim lại: khoảng trắng đầu hay cuối trong
// quoted local-part là một phần của địa chỉ, trim sẽ biến địa chỉ khác thành alias (SPEC-3/R-02).
function sameAddress(left, right) {
    return left.toLowerCase() === right.toLowerCase();
}
const isControl = (code) => code <= 0x1f || code === 0x7f;
const isFoldingSpace = (ch) => ch === '\t' || ch === '\r' || ch === '\n';
// Đọc chuỗi trong ngoặc kép hoặc ngoặc vuông từ vị trí start (ký tự mở); trả về nội dung đã bỏ quoted-pair và vị trí sau ký tự đóng.
function readDelimited(input, start, close) {
    let text = '';
    for (let i = start + 1; i < input.length; i += 1) {
        const ch = input.charAt(i);
        if (isControl(ch.charCodeAt(0)))
            return null;
        if (ch === '\\' && i + 1 < input.length) {
            i += 1;
            if (isControl(input.charCodeAt(i)))
                return null;
            text += input.charAt(i);
        }
        else if (ch === close) {
            return { text, next: i + 1 };
        }
        else {
            text += ch;
        }
    }
    return null;
}
// Bỏ comment lồng nhau từ vị trí start (dấu mở); trả về vị trí sau dấu đóng.
function skipComment(input, start) {
    let depth = 0;
    for (let i = start; i < input.length; i += 1) {
        const ch = input.charAt(i);
        if (isControl(ch.charCodeAt(0)))
            return null;
        if (ch === '\\') {
            i += 1;
            if (isControl(input.charCodeAt(i)))
                return null;
        }
        else if (ch === '(') {
            depth += 1;
        }
        else if (ch === ')') {
            depth -= 1;
            if (depth === 0)
                return i + 1;
        }
    }
    return null;
}
// Chuỗi không đóng ngoặc kép, ngoặc vuông hay comment là header hỏng: không địa chỉ nào được tin.
function tokenize(input) {
    // Ký tự điều khiển làm header hỏng (NUL làm Postgres từ chối ghi chỉ mục); ngoại lệ duy nhất là khoảng trắng hợp lệ
    // ngoài địa chỉ: HTAB và gấp dòng CRLF theo sau bởi khoảng trắng (chuỗi ngoặc kép, comment, domain-literal tự kiểm lại).
    for (let c = 0; c < input.length; c += 1) {
        const ch = input.charAt(c);
        if (isControl(ch.charCodeAt(0)) && !isFoldingSpace(ch))
            return null;
        if (ch === '\r' && input.charAt(c + 1) !== '\n')
            return null;
        if (ch === '\n' && (input.charAt(c - 1) !== '\r' || (input.charAt(c + 1) !== ' ' && input.charAt(c + 1) !== '\t')))
            return null;
    }
    const tokens = [];
    let i = 0;
    while (i < input.length) {
        const ch = input.charAt(i);
        if (SPACE.has(ch)) {
            i += 1;
        }
        else if (ch === '(') {
            const next = skipComment(input, i);
            if (next === null)
                return null;
            i = next;
        }
        else if (ch === '"' || ch === '[') {
            const read = readDelimited(input, i, ch === '"' ? '"' : ']');
            if (read === null)
                return null;
            tokens.push(ch === '"' ? { kind: 'word', text: read.text } : { kind: 'literal', text: `[${read.text}]` });
            i = read.next;
        }
        else if (PUNCT.has(ch)) {
            tokens.push({ kind: 'punct', text: ch });
            i += 1;
        }
        else if (NOT_ATEXT.has(ch)) {
            return null;
        }
        else {
            let end = i;
            while (end < input.length && !SPACE.has(input.charAt(end)) && !NOT_ATEXT.has(input.charAt(end)))
                end += 1;
            tokens.push({ kind: 'word', text: input.slice(i, end) });
            i = end;
        }
    }
    return tokens;
}
const isPunct = (token, text) => token?.kind === 'punct' && token.text === text;
// addr-spec = local-part "@" domain; local-part và domain là các từ cách nhau đúng một dấu chấm, domain còn có thể là domain-literal.
function joinDotted(tokens) {
    let out = '';
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        if (i % 2 === 1) {
            if (!isPunct(token, '.'))
                return null;
            out += '.';
        }
        else {
            if (token.kind === 'punct')
                return null;
            out += token.text;
        }
    }
    return tokens.length % 2 === 1 ? out : null;
}
function parseAddrSpec(tokens) {
    const at = tokens.findIndex((token) => isPunct(token, '@'));
    if (at < 1 || tokens.findIndex((token, index) => index > at && isPunct(token, '@')) !== -1)
        return null;
    const local = joinDotted(tokens.slice(0, at));
    const domain = joinDotted(tokens.slice(at + 1));
    return local === null || domain === null ? null : `${local}@${domain}`;
}
// Mọi địa chỉ (đã trim và lower) trong MỘT giá trị header địa chỉ, kể cả thành viên của nhóm "Tên: a, b;".
function parseAddressList(headerValue) {
    const tokens = tokenize(headerValue);
    if (tokens === null)
        return [];
    const found = [];
    const add = (address) => {
        if (address !== null)
            found.push(address.toLowerCase());
    };
    let pending = [];
    let inGroup = false;
    let afterAngle = false;
    const flush = () => {
        if (!afterAngle)
            add(parseAddrSpec(pending));
        pending = [];
        afterAngle = false;
    };
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        if (isPunct(token, ',') || isPunct(token, ';')) {
            if (isPunct(token, ';'))
                inGroup = false;
            flush();
        }
        else if (isPunct(token, ':') && !inGroup) {
            // Phần trước ":" là tên nhóm.
            inGroup = true;
            pending = [];
            afterAngle = false;
        }
        else if (isPunct(token, '<')) {
            let close = i + 1;
            while (close < tokens.length && !isPunct(tokens[close], '>'))
                close += 1;
            if (close === tokens.length)
                return found;
            let inner = tokens.slice(i + 1, close);
            // obs-route "@a,@b:" đứng trước addr-spec trong ngoặc nhọn.
            if (isPunct(inner[0], '@')) {
                const colon = inner.findIndex((t) => isPunct(t, ':'));
                inner = colon === -1 ? [] : inner.slice(colon + 1);
            }
            add(parseAddrSpec(inner));
            pending = [];
            afterAngle = true;
            i = close;
        }
        else {
            pending.push(token);
        }
    }
    flush();
    return found;
}
// Mọi địa chỉ đã chuẩn hóa từ mọi bản của một header (thư có thể có nhiều header To), không trùng, giữ thứ tự xuất hiện.
function extractAddresses(headerValues) {
    const seen = new Set();
    for (const value of headerValues) {
        for (const address of parseAddressList(value))
            seen.add(address);
    }
    return [...seen];
}
