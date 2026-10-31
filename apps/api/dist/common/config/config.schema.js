"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.configSchema = void 0;
const node_net_1 = require("node:net");
const zod_1 = require("zod");
// Thông báo schema và refine không bao giờ được chứa giá trị nhận được: config-check in issue.message ra pipeline.
// Khoảng thời gian trong tệp YAML viết kèm đơn vị ("15m", "24h"); sau khi đọc là số giây.
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86_400 };
const duration = zod_1.z
    .string()
    .regex(/^[1-9]\d*[smhd]$/, 'phải có dạng số kèm đơn vị s, m, h hoặc d (ví dụ 15m, 24h)')
    .transform((value) => Number(value.slice(0, -1)) * UNIT_SECONDS[value.slice(-1)]);
const bytes = zod_1.z.number().int().positive();
// DSN-1/RZ-89: CORS so khớp nguyên văn với header Origin nên chỉ nhận origin trần (không dấu / cuối, không đường dẫn).
const origin = zod_1.z
    .url()
    .refine((value) => URL.canParse(value) && new URL(value).origin === value, 'phải là origin trần dạng https://host[:cổng], không có đường dẫn hay dấu / ở cuối');
// DSN-1/DM-44: múi giờ IANA có thật, Intl từ chối tên không biết bằng RangeError.
const timezone = zod_1.z.string().refine((value) => {
    try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
    }
    catch {
        return false;
    }
}, 'phải là tên múi giờ IANA có thật (ví dụ Asia/Ho_Chi_Minh)');
// Mục vắng mặt coi như {} để khóa bắt buộc bên trong báo thiếu theo tên đầy đủ (ví dụ ops.mailbox).
// Strict: khóa lạ (gõ sai tên) làm khởi động thất bại thay vì bị bỏ qua (SPEC-4/R-04).
const section = (shape) => zod_1.z.preprocess((value) => value ?? {}, zod_1.z.object(shape).strict());
// SPEC-4/R-04, DSN-1/RZ-80: schema của tệp cấu hình theo môi trường (DSN-1/DM-37).
exports.configSchema = zod_1.z
    .object({
    // Khóa bắt buộc, không có mặc định: không mặc định nào trỏ tới một hộp thư hay một người cụ thể.
    ops: section({ mailbox: zod_1.z.email() }),
    // DSN-1/DM-45: bắt buộc, không có giá trị mặc định (owner chốt sau khi đo ở staging).
    release: section({ lock_stale_after: duration }),
    // DSN-1/RZ-89: origin web của môi trường, dùng cho CORS.
    web: section({ origin }),
    // DSN-1/DM-10: SESSION_TTL mặc định 24h.
    session: section({ ttl: duration.prefault('24h') }),
    // SPEC-1/R-12, DSN-1/DM-11: bốn tham số khóa tạm là mặc định cấu hình được (ngưỡng tài khoản 5, ngưỡng IP 20, cửa sổ 15 phút,
    // thời gian khóa 15 phút) cộng danh sách IP văn phòng.
    login: section({
        account_threshold: zod_1.z.number().int().positive().default(5),
        source_threshold: zod_1.z.number().int().positive().default(20),
        window: duration.prefault('15m'),
        lock_duration: duration.prefault('15m'),
        // SPEC-1/R-12: IP văn phòng dùng ngưỡng nguồn 100 thay cho source_threshold. Tùy chọn: owner cấp giá trị vào infra/config.
        office_ips: zod_1.z.array(zod_1.z.string().refine((value) => (0, node_net_1.isIP)(value) !== 0, 'phải là địa chỉ IP hợp lệ')).default([]),
    }),
    // DSN-1/CMP-10, DEC-13: địa chỉ gửi đã xác minh và region của SES cho cảnh báo vận hành. Tùy chọn vì owner cấp sau; thiếu một trong hai thì
    // không gửi được thư cảnh báo (sự cố vẫn được ghi, log báo chưa cấu hình).
    alerts: section({ from_address: zod_1.z.email().optional(), ses_region: zod_1.z.string().min(1).optional() }),
    // DSN-1/RZ-06, API-81: audience và service account của token OIDC Pub/Sub gọi /internal/gmail/push. Tùy chọn vì owner cấp sau;
    // thiếu một trong hai thì PubsubOidcGuard từ chối mọi token.
    gmail_push: section({ oidc_audience: zod_1.z.string().min(1).optional(), oidc_service_account: zod_1.z.email().optional() }),
    // DSN-1/RZ-93: giới hạn body của request qua backend (trả 413 khi vượt); bắt buộc, không nguồn nào cho mặc định.
    http: section({ body_limit_bytes: bytes }),
    // DSN-1/DM-38..DM-41
    limits: section({
        attachment_per_mail_bytes: bytes.default(26_214_400),
        drive_upload_bytes: bytes.default(268_435_456),
        unsent_upload_per_alias_bytes: bytes.default(52_428_800),
        drive_quota_per_alias_bytes: bytes.default(10_737_418_240),
    }),
    // DSN-1/DM-44
    company: section({ timezone: timezone.default('Asia/Ho_Chi_Minh') }),
    // SPEC-4/R-04: feature switch không đặt thì tắt; gỡ khỏi tệp thì tắt tính năng mà không đổi code.
    features: section({ mail_search: zod_1.z.boolean().default(false) }),
})
    .strict();
