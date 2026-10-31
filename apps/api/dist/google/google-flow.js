"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GOOGLE_FLOW = void 0;
// DSN-1/RZ-36: mỗi lời gọi mạo danh mang ngữ cảnh luồng; allowlist của bốn loại hộp thư đặc biệt gắn với đúng luồng của chúng.
exports.GOOGLE_FLOW = {
    // Thao tác thường của app trên hub của môi trường (và admin directory ở mọi luồng).
    hub: 'hub',
    // SPEC-2/R-07: hộp thư kiểm tra.
    probe: 'probe',
    // SPEC-2/R-17: hộp thư liên kết của admin.
    linked_mailbox: 'linked_mailbox',
    // SPEC-2/R-13: hub ứng viên khi thêm hoặc bật lại hub (DSN-1/API-40, API-42).
    candidate_hub: 'candidate_hub',
    // SPEC-2/R-18: hộp thư nhân viên đang trong job chuyển đổi.
    conversion: 'conversion',
};
