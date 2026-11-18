"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GOOGLE_RUNTIME_OVERRIDES = void 0;
exports.hubAddressesFrom = hubAddressesFrom;
exports.googleOptionsFromConfig = googleOptionsFromConfig;
const federated_token_1 = require("./federated-token");
// PLAN-3/TK-51, DSN-1/DEC-11, DSN-1/IC-07: nối Google vào ứng dụng đang chạy. Tùy chọn của GoogleModule đọc từ cấu hình môi trường (CONFIG) lúc
// khởi tạo module, không phải lúc nạp tệp, vì tệp cấu hình chỉ nạp được khi ứng dụng khởi động.
// Chỉ test ghi đè: nhà cung cấp federatedToken thay cho WIF thật, fetch của TokenProvider (IAM Credentials và đổi token) và địa chỉ gốc Gmail.
// Không có thì ứng dụng chạy với WIF và Google thật.
exports.GOOGLE_RUNTIME_OVERRIDES = Symbol('GOOGLE_RUNTIME_OVERRIDES');
// DSN-1/RZ-36, SPEC-4/R-06: hub của môi trường là mọi dòng của bảng hub (không lọc trạng thái: hub nào do admin thêm sau khi kiểm thì thuộc môi trường),
// đọc lại mỗi lần cổng mạo danh hỏi để hub vừa gỡ mất quyền ngay.
function hubAddressesFrom(pool) {
    return async () => (await pool.query('SELECT address FROM hub')).rows.map((row) => row.address);
}
function googleOptionsFromConfig(config, pool, overrides = {}) {
    const { google } = config;
    return {
        serviceAccount: google.service_account,
        // DSN-1/DEC-11: mỗi lần xin đổi lại từ role IAM của EC2, không lưu token.
        federatedToken: overrides.federatedToken ?? (0, federated_token_1.createFederatedTokenProvider)({ audience: google.wif_audience, region: google.aws_region }),
        hubAddresses: hubAddressesFrom(pool),
        directoryAdmin: google.directory_admin,
        probeMailboxes: google.probe_mailboxes,
        // DSN-1/DM-23: LINKED_MAILBOXES là map admin sang hộp thư liên kết; cổng mạo danh chỉ cần các hộp thư liên kết.
        linkedMailboxes: Object.values(google.linked_mailboxes),
    };
}
