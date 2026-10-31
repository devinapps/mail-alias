"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ImpersonationGate = exports.ImpersonationDeniedError = void 0;
const google_flow_1 = require("./google-flow");
class ImpersonationDeniedError extends Error {
    flow;
    code = 'impersonation_denied';
    constructor(flow) {
        // Không đưa địa chỉ vào thông báo: lỗi có thể đi tiếp tới phản hồi HTTP; địa chỉ nằm ở dòng log.
        super(`Impersonation refused in flow ${flow}`);
        this.flow = flow;
        this.name = 'ImpersonationDeniedError';
    }
}
exports.ImpersonationDeniedError = ImpersonationDeniedError;
const MAX_ADDRESS_LENGTH = 254;
const MAX_LOGGED_LENGTH = 254;
// Chỉ ASCII, không khoảng trắng: người gọi mạo danh đúng chuỗi thô nên cổng chỉ duyệt chuỗi đã ở dạng chuẩn.
const ADDRESS_SHAPE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
// Chỉ hạ A-Z; toLowerCase() của Unicode biến dấu Kelvin (U+212A) thành "k" nên không dùng.
const asciiLower = (value) => value.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
// Dạng chuẩn của một địa chỉ, hoặc undefined khi chuỗi không phải địa chỉ ASCII gọn (có khoảng trắng, ký tự ngoài ASCII, quá dài, rỗng).
// Chữ hoa ASCII được chấp nhận và so khớp theo chữ thường; mọi mục cấu hình cũng được hạ chữ thường bằng cùng hàm này.
function toCanonical(address) {
    if (address.length > MAX_ADDRESS_LENGTH || !ADDRESS_SHAPE.test(address))
        return undefined;
    return asciiLower(address);
}
// Mục cấu hình (người vận hành gõ tay): bỏ khoảng trắng hai đầu; mục trống hay không phải địa chỉ bị bỏ, không bao giờ khớp.
function configEntries(entries) {
    const out = [];
    for (const entry of entries) {
        const canonical = typeof entry === 'string' ? toCanonical(entry.trim()) : undefined;
        if (canonical !== undefined)
            out.push(canonical);
    }
    return out;
}
// Dòng log chỉ mang ASCII in được: ký tự khác (kể cả khoảng trắng, ký tự điều khiển) thoát thành \uXXXX, cắt ở MAX_LOGGED_LENGTH.
function toLoggable(mailbox) {
    let out = '';
    for (const char of mailbox.slice(0, MAX_LOGGED_LENGTH)) {
        const code = char.codePointAt(0);
        if (code >= 0x21 && code <= 0x7e)
            out += char;
        else if (code <= 0xffff)
            out += `\\u${code.toString(16).padStart(4, '0')}`;
        else
            out += `\\u{${code.toString(16)}}`;
    }
    return out.slice(0, MAX_LOGGED_LENGTH);
}
// Cấp theo lần: hai lần cấp chồng nhau cho cùng địa chỉ thì gỡ một lần chưa làm mất quyền của lần còn lại.
// Khoá chỉ hạ chữ hoa ASCII; địa chỉ không ở dạng chuẩn không bao giờ qua được assertAllowed nên không khớp được.
class Grants {
    counts = new Map();
    add(address) {
        const key = asciiLower(address);
        this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
        let released = false;
        return () => {
            if (released)
                return;
            released = true;
            const left = (this.counts.get(key) ?? 1) - 1;
            if (left <= 0)
                this.counts.delete(key);
            else
                this.counts.set(key, left);
        };
    }
    has(address) {
        return this.counts.has(address);
    }
}
// SPEC-2/R-15, SPEC-4/R-06, DSN-1/RZ-36, DSN-1/RZ-82: cổng mạo danh của một môi trường.
//
// QUYẾT ĐỊNH (chưa được owner xác nhận; đây là cách đọc SPEC-2/R-15 và SPEC-4/R-06): hub của môi trường và admin directory
// được mạo danh ở MỌI luồng; bốn loại hộp thư còn lại (kiểm tra, liên kết, hub ứng viên, nhân viên đang chuyển đổi) chỉ
// trong đúng luồng của chúng. TK-28 và PLAN-3 không được giả định khác khi chưa có xác nhận.
//
// Dạng chuẩn: cổng chỉ duyệt địa chỉ ASCII, không khoảng trắng, đúng dạng địa chỉ; chữ hoa ASCII được chấp nhận và so khớp
// theo chữ thường (Google coi phần chữ không phân biệt hoa thường). Mọi thứ khác bị từ chối, không chuẩn hoá hộ người gọi.
class ImpersonationGate {
    options;
    directoryAdmin;
    probe;
    linked;
    candidateHubs = new Grants();
    conversionMailboxes = new Grants();
    constructor(options) {
        this.options = options;
        const [directoryAdmin] = configEntries([options.directoryAdmin]);
        if (directoryAdmin === undefined) {
            throw new Error('ImpersonationGate: directoryAdmin must be a non-blank address');
        }
        this.directoryAdmin = directoryAdmin;
        this.probe = new Set(configEntries(options.probeMailboxes));
        this.linked = new Set(configEntries(options.linkedMailboxes));
    }
    // SPEC-2/R-13: hub ứng viên của một lần thêm hoặc bật lại hub; gọi hàm trả về khi lần đó kết thúc.
    grantCandidateHub(address) {
        return this.candidateHubs.add(address);
    }
    // SPEC-2/R-18: hộp thư nhân viên trong job chuyển đổi; gọi hàm trả về khi job kết thúc.
    grantConversionMailbox(address) {
        return this.conversionMailboxes.add(address);
    }
    // Ném ImpersonationDeniedError và ghi log (không mang bí mật) khi mailbox ngoài allowlist của luồng.
    async assertAllowed(flow, mailbox) {
        const address = toCanonical(mailbox);
        const verdict = address === undefined ? 'denied' : await this.decide(flow, address);
        if (verdict === 'allowed')
            return;
        // Lỗi của nguồn danh sách hub không đưa vào log: có thể mang chuỗi kết nối.
        this.options.logger.warn(verdict === 'hub_list_unavailable'
            ? { flow, mailbox: toLoggable(mailbox), reason: verdict }
            : { flow, mailbox: toLoggable(mailbox) }, 'Impersonation request refused');
        throw new ImpersonationDeniedError(flow);
    }
    // Xét admin directory và allowlist riêng của luồng trước; chỉ đọc danh sách hub khi cần, nên nguồn danh sách hub hỏng
    // không làm hỏng các luồng không cần nó.
    async decide(flow, address) {
        if (address === this.directoryAdmin || this.flowSetHas(flow, address))
            return 'allowed';
        try {
            for (const hub of configEntries(await this.options.hubAddresses())) {
                if (hub === address)
                    return 'allowed';
            }
        }
        catch {
            return 'hub_list_unavailable';
        }
        return 'denied';
    }
    flowSetHas(flow, address) {
        switch (flow) {
            case google_flow_1.GOOGLE_FLOW.probe:
                return this.probe.has(address);
            case google_flow_1.GOOGLE_FLOW.linked_mailbox:
                return this.linked.has(address);
            case google_flow_1.GOOGLE_FLOW.candidate_hub:
                return this.candidateHubs.has(address);
            case google_flow_1.GOOGLE_FLOW.conversion:
                return this.conversionMailboxes.has(address);
            default:
                return false;
        }
    }
}
exports.ImpersonationGate = ImpersonationGate;
