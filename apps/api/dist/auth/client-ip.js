"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClientIpResolver = exports.UNKNOWN_SOURCE_KEY = void 0;
exports.normalizeIp = normalizeIp;
exports.sourceKeyOf = sourceKeyOf;
const node_net_1 = require("node:net");
const common_1 = require("@nestjs/common");
// Khóa nguồn khi không biết IP (không bao giờ xảy ra sau Caddy): mọi request không rõ nguồn dùng chung một xô.
exports.UNKNOWN_SOURCE_KEY = '0.0.0.0';
// Tám nhóm 16 bit của một địa chỉ IPv6 hợp lệ (đã qua isIP), kể cả dạng nén `::` và đuôi IPv4.
function hextets(ip) {
    let text = ip;
    const tail = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
    if (tail) {
        const o = tail[1].split('.').map(Number);
        text = `${text.slice(0, -tail[1].length)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
    }
    const halves = text.split('::');
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    const fill = halves.length > 1 ? 8 - left.length - right.length : 0;
    return [...left, ...Array(fill).fill('0'), ...right].map((group) => parseInt(group, 16));
}
// IP hợp lệ về dạng chuẩn để so và ghi: bỏ zone id, IPv4 viết dạng IPv6 (::ffff:a.b.c.d, cả dạng hex) về IPv4; không phải IP thì null.
function normalizeIp(raw) {
    if (typeof raw !== 'string')
        return null;
    const ip = raw.trim().split('%')[0];
    const kind = (0, node_net_1.isIP)(ip);
    if (kind === 4)
        return ip;
    if (kind !== 6)
        return null;
    const groups = hextets(ip);
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
        return `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
    }
    return ip.toLowerCase();
}
// SPEC-1/R-12, DSN-1/DM-11: khóa nguồn là IPv4 nguyên văn hoặc tiền tố /64 của IPv6 (mọi client trong một /64 chung một bộ đếm).
function sourceKeyOf(ip) {
    const normalized = normalizeIp(ip);
    if (normalized === null)
        return exports.UNKNOWN_SOURCE_KEY;
    if ((0, node_net_1.isIP)(normalized) === 4)
        return normalized;
    return `${hextets(normalized).slice(0, 4).map((group) => group.toString(16)).join(':')}::/64`;
}
// DSN-1/API-01: IP nguồn do proxy tin cậy đầu tiên của hạ tầng (Caddy) đặt trong X-Forwarded-For. Caddy ghi đè header mà client gửi lên
// (không cấu hình trusted_proxies) và thêm IP kết nối vào cuối, nên chỉ tin mục CUỐI: mục đầu có thể do client tự gửi để giả nguồn.
// Không có header, hoặc mục cuối không phải IP, thì dùng địa chỉ kết nối (chạy không qua Caddy, như test). Cổng của api chỉ mở trong
// mạng Compose cho Caddy; ai gọi thẳng được vào api thì đặt được header này.
let ClientIpResolver = class ClientIpResolver {
    resolve(request) {
        const { headers, ip, socket } = request;
        const header = headers?.['x-forwarded-for'];
        const values = Array.isArray(header) ? header : typeof header === 'string' ? [header] : [];
        const last = values.flatMap((value) => String(value).split(',')).at(-1)?.trim();
        return (last ? normalizeIp(last) : null) ?? normalizeIp(ip ?? socket?.remoteAddress);
    }
};
exports.ClientIpResolver = ClientIpResolver;
exports.ClientIpResolver = ClientIpResolver = __decorate([
    (0, common_1.Injectable)()
], ClientIpResolver);
