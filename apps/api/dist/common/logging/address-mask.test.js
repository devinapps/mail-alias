"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_stream_1 = require("node:stream");
const vitest_1 = require("vitest");
const address_mask_1 = require("./address-mask");
const logger_1 = require("./logger");
// PLAN-4/TK-60, SPEC-3/R-29, DSN-1/RZ-73: địa chỉ người gửi, người nhận chỉ vào log dạng che l***@domain.
const LAN = 'lan@company-domain';
const MINH = 'minh@company-domain';
function capture() {
    const chunks = [];
    const stream = new node_stream_1.Writable({
        write(chunk, _encoding, done) {
            chunks.push(chunk.toString());
            done();
        },
    });
    return { stream, raw: () => chunks.join('') };
}
(0, vitest_1.describe)('che địa chỉ trong log (PLAN-4/TK-60)', () => {
    (0, vitest_1.it)('SPEC-3/AC-117: maskAddress giữ chữ đầu và miền, che phần còn lại của tên', () => {
        (0, vitest_1.expect)((0, address_mask_1.maskAddress)(LAN)).toBe('l***@company-domain');
        (0, vitest_1.expect)((0, address_mask_1.maskAddress)(MINH)).toBe('m***@company-domain');
    });
    (0, vitest_1.it)('SPEC-3/AC-117: maskAddressesIn che mọi địa chỉ trong chuỗi, kể cả dạng "Tên <địa chỉ>" và danh sách', () => {
        (0, vitest_1.expect)((0, address_mask_1.maskAddressesIn)(`Lan <${LAN}>, ${MINH}; x.y+tag@mail.example.invalid`)).toBe('Lan <l***@company-domain>, m***@company-domain; x***@mail.example.invalid');
        (0, vitest_1.expect)((0, address_mask_1.maskAddressesIn)('không có địa chỉ')).toBe('không có địa chỉ');
    });
    (0, vitest_1.it)('SPEC-3/AC-117: che hai lần không đổi kết quả', () => {
        const once = (0, address_mask_1.maskAddressesIn)(`${LAN} ${MINH}`);
        (0, vitest_1.expect)((0, address_mask_1.maskAddressesIn)(once)).toBe(once);
    });
    (0, vitest_1.it)('SPEC-3/AC-117: logger che địa chỉ trong msg, trường chuỗi, mảng, object lồng và bindings của child', () => {
        const out = capture();
        const logger = (0, logger_1.createLogger)({ stream: out.stream });
        logger.child({ actor: LAN }).info({ sender: LAN, recipients: [MINH], nested: { peer: `Minh <${MINH}>` } }, `gửi từ ${LAN} tới ${MINH}`);
        const raw = out.raw();
        (0, vitest_1.expect)(raw).not.toContain(LAN);
        (0, vitest_1.expect)(raw).not.toContain(MINH);
        (0, vitest_1.expect)(raw).toContain('l***@company-domain');
        (0, vitest_1.expect)(raw).toContain('m***@company-domain');
    });
    (0, vitest_1.it)('SPEC-3/AC-117: không đổi việc che mật khẩu trong URL userinfo và token', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info({ url: 'https://svc:ZZ-Pass-91!@host.example.invalid/x?token=abc' }, 'call');
        const raw = out.raw();
        (0, vitest_1.expect)(raw).not.toContain('ZZ-Pass-91!');
        (0, vitest_1.expect)(raw).not.toContain('token=abc');
        (0, vitest_1.expect)(raw).toContain('host.example.invalid');
    });
});
