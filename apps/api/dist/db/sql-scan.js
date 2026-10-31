"use strict";
// Bộ tách từ vựng SQL của PostgreSQL, đủ để biết một đoạn là mã, chú thích, chuỗi, tên trong "..." hay thân $tag$...$tag$.
// Dùng chung cho bộ dò migration (migrate.ts) và bộ kiểm tra FOR UPDATE (transaction.ts).
//
// Nguyên tắc an toàn: khi không chắc thì tách theo hướng "ăn nhiều hơn" thành chuỗi chứ không thành chú thích, vì phần
// chuỗi vẫn bị bộ dò đọc còn phần chú thích thì không. Do đó:
//  - chuỗi có tiền tố E (kể cả khi chữ E dính liền sau một từ) coi dấu gạch chéo ngược là ký tự thoát.
//  - dấu đô la có tag luôn mở chuỗi dollar, kể cả khi dính liền sau một từ.
//  - chuỗi hay chú thích khối không đóng được đánh dấu unterminated thay vì bị bỏ qua.
Object.defineProperty(exports, "__esModule", { value: true });
exports.tokenizeSql = tokenizeSql;
exports.maskTokens = maskTokens;
exports.maskSql = maskSql;
const DOLLAR_OPEN = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
function endOfLineComment(sql, from) {
    let end = from;
    while (end < sql.length && sql[end] !== '\n' && sql[end] !== '\r')
        end += 1;
    return end;
}
// Chú thích khối lồng nhau (/* /* */ */) như PostgreSQL; trả vị trí sau */ ngoài cùng, hoặc null nếu không đóng.
function endOfBlockComment(sql, from) {
    let depth = 1;
    let index = from + 2;
    while (index < sql.length) {
        if (sql.startsWith('/*', index)) {
            depth += 1;
            index += 2;
        }
        else if (sql.startsWith('*/', index)) {
            depth -= 1;
            index += 2;
            if (depth === 0)
                return index;
        }
        else {
            index += 1;
        }
    }
    return null;
}
// Chuỗi '...' ('' là dấu nháy, và \ thoát ký tự kế tiếp khi là E'...'); quote là ' hoặc ".
function endOfQuoted(sql, from, quote, backslashEscapes) {
    let index = from + 1;
    while (index < sql.length) {
        const char = sql[index];
        if (backslashEscapes && char === '\\') {
            index += 2;
        }
        else if (char === quote) {
            if (sql[index + 1] === quote)
                index += 2;
            else
                return index + 1;
        }
        else {
            index += 1;
        }
    }
    return null;
}
function tokenizeSql(sql) {
    const tokens = [];
    let codeStart = 0;
    let index = 0;
    const push = (kind, end, terminated) => {
        if (index > codeStart)
            tokens.push({ kind: 'code', text: sql.slice(codeStart, index) });
        const token = { kind, text: sql.slice(index, end) };
        if (!terminated)
            token.unterminated = true;
        tokens.push(token);
        index = end;
        codeStart = end;
    };
    while (index < sql.length) {
        const char = sql[index];
        if (char === '-' && sql[index + 1] === '-') {
            push('comment', endOfLineComment(sql, index), true);
        }
        else if (char === '/' && sql[index + 1] === '*') {
            const end = endOfBlockComment(sql, index);
            push('comment', end ?? sql.length, end !== null);
        }
        else if (char === "'") {
            const escapes = index > 0 && (sql[index - 1] === 'e' || sql[index - 1] === 'E');
            const end = endOfQuoted(sql, index, "'", escapes);
            push('string', end ?? sql.length, end !== null);
        }
        else if (char === '"') {
            const end = endOfQuoted(sql, index, '"', false);
            push('ident', end ?? sql.length, end !== null);
        }
        else if (char === '$') {
            DOLLAR_OPEN.lastIndex = index;
            const open = DOLLAR_OPEN.exec(sql);
            if (open) {
                const close = sql.indexOf(open[0], index + open[0].length);
                push('dollar', close === -1 ? sql.length : close + open[0].length, close !== -1);
            }
            else {
                index += 1;
            }
        }
        else {
            index += 1;
        }
    }
    if (sql.length > codeStart)
        tokens.push({ kind: 'code', text: sql.slice(codeStart) });
    return tokens;
}
// Chỉ giữ mã: chú thích thành một dấu cách, chuỗi thành '', tên trong "..." thành x, thân $..$ thành $$.
function maskTokens(tokens) {
    return tokens
        .map((token) => {
        switch (token.kind) {
            case 'comment':
                return ' ';
            case 'string':
                return "''";
            case 'ident':
                return 'x';
            case 'dollar':
                return '$$';
            default:
                return token.text;
        }
    })
        .join('');
}
function maskSql(sql) {
    return maskTokens(tokenizeSql(sql));
}
