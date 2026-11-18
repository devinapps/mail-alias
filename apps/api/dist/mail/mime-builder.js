"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildMimeMessage = buildMimeMessage;
const node_crypto_1 = require("node:crypto");
const encode_filename_1 = require("../common/mime/encode-filename");
const encode_header_1 = require("../common/mime/encode-header");
const wrapBase64 = (content) => (Buffer.from(content).toString('base64').match(/.{1,76}/g) ?? []).join(encode_header_1.CRLF);
const boundary = () => `=_${(0, node_crypto_1.randomBytes)(16).toString('hex')}`;
const entity = (headers, body) => `${headers.join(encode_header_1.CRLF)}${encode_header_1.CRLF}${encode_header_1.CRLF}${body}`;
function bodyEntity(text, html) {
    const textPart = (type, content) => entity([`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64'], wrapBase64(Buffer.from(content, 'utf8')));
    if (html === undefined)
        return textPart('text/plain', text ?? '');
    if (text === undefined)
        return textPart('text/html', html);
    const edge = boundary();
    return entity([`Content-Type: multipart/alternative; boundary="${edge}"`], [`--${edge}`, textPart('text/plain', text), `--${edge}`, textPart('text/html', html), `--${edge}--`].join(encode_header_1.CRLF));
}
function attachmentEntity(attachment) {
    const filename = (0, encode_filename_1.sanitizeFilename)(attachment.filename);
    return entity([
        `Content-Type: ${(0, encode_filename_1.contentTypeOf)(filename)}`,
        'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment;${encode_header_1.CRLF} ${(0, encode_filename_1.filenameParams)(filename).join(`;${encode_header_1.CRLF} `)}`,
    ], wrapBase64(attachment.content));
}
// Trả thư dạng văn bản CRLF, mọi dòng dưới 998 ký tự, sẵn để gửi qua users.messages.send.
function buildMimeMessage(input) {
    const headers = [
        (0, encode_header_1.encodeAddressHeader)('From', input.from.displayName, input.from.address),
        // SPEC-3/R-11: Reply-To là địa chỉ alias.
        (0, encode_header_1.foldHeader)('Reply-To', [(0, encode_header_1.sanitizeHeaderValue)(input.from.address)]),
        (0, encode_header_1.encodeAddressList)('To', input.to),
    ];
    if (input.cc !== undefined && input.cc.length > 0)
        headers.push((0, encode_header_1.encodeAddressList)('Cc', input.cc));
    if (input.bcc !== undefined && input.bcc.length > 0)
        headers.push((0, encode_header_1.encodeAddressList)('Bcc', input.bcc));
    headers.push((0, encode_header_1.encodeTextHeader)('Subject', input.subject), `Date: ${(input.date ?? new Date()).toUTCString()}`, 'MIME-Version: 1.0');
    if (input.inReplyTo !== undefined)
        headers.push((0, encode_header_1.foldHeader)('In-Reply-To', [(0, encode_header_1.sanitizeHeaderValue)(input.inReplyTo)]));
    if (input.references !== undefined && input.references.length > 0)
        headers.push((0, encode_header_1.foldHeader)('References', input.references.map(encode_header_1.sanitizeHeaderValue)));
    const body = bodyEntity(input.text, input.html);
    const attachments = input.attachments ?? [];
    if (attachments.length === 0)
        return `${headers.join(encode_header_1.CRLF)}${encode_header_1.CRLF}${body}${encode_header_1.CRLF}`;
    const edge = boundary();
    const mixed = [`--${edge}`, body, ...attachments.flatMap((attachment) => [`--${edge}`, attachmentEntity(attachment)]), `--${edge}--`].join(encode_header_1.CRLF);
    return `${headers.join(encode_header_1.CRLF)}${encode_header_1.CRLF}Content-Type: multipart/mixed; boundary="${edge}"${encode_header_1.CRLF}${encode_header_1.CRLF}${mixed}${encode_header_1.CRLF}`;
}
