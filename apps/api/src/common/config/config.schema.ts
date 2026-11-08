import { isIP } from 'node:net';
import { z } from 'zod';
import { secretParameterName } from './secrets';

// Thông báo schema và refine không bao giờ được chứa giá trị nhận được: config-check in issue.message ra pipeline.
// Khoảng thời gian trong tệp YAML viết kèm đơn vị ("15m", "24h"); sau khi đọc là số giây.
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86_400 } as const;

const duration = z
  .string()
  .regex(/^[1-9]\d*[smhd]$/, 'phải có dạng số kèm đơn vị s, m, h hoặc d (ví dụ 15m, 24h)')
  .transform((value) => Number(value.slice(0, -1)) * UNIT_SECONDS[value.slice(-1) as keyof typeof UNIT_SECONDS]);

const bytes = z.number().int().positive();

// DSN-1/RZ-89: CORS so khớp nguyên văn với header Origin nên chỉ nhận origin trần (không dấu / cuối, không đường dẫn).
const origin = z
  .url()
  .refine(
    (value) => URL.canParse(value) && new URL(value).origin === value,
    'phải là origin trần dạng https://host[:cổng], không có đường dẫn hay dấu / ở cuối',
  );

// DSN-1/DM-44: múi giờ IANA có thật, Intl từ chối tên không biết bằng RangeError.
const timezone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'phải là tên múi giờ IANA có thật (ví dụ Asia/Ho_Chi_Minh)');

// Mục vắng mặt coi như {} để khóa bắt buộc bên trong báo thiếu theo tên đầy đủ (ví dụ ops.mailbox).
// Strict: khóa lạ (gõ sai tên) làm khởi động thất bại thay vì bị bỏ qua (SPEC-4/R-04).
const section = <T extends z.ZodRawShape>(shape: T) =>
  z.preprocess((value) => value ?? {}, z.object(shape).strict());

// DSN-1/RZ-23: domain của địa chỉ là hostname chữ thường (địa chỉ được lowercase trước khi so), ít nhất hai nhãn.
const domain = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/,
    'phải là domain chữ thường dạng example.com, không có @',
  );

// SPEC-4/R-04, DSN-1/RZ-80: schema của tệp cấu hình theo môi trường (DSN-1/DM-37).
export const configSchema = z
  .object({
    // Khóa bắt buộc, không có mặc định: không mặc định nào trỏ tới một hộp thư hay một người cụ thể.
    ops: section({ mailbox: z.email() }),
    // DSN-1/DM-45: bắt buộc, không có giá trị mặc định (owner chốt sau khi đo ở staging).
    release: section({ lock_stale_after: duration }),
    // DSN-1/RZ-89: origin web của môi trường, dùng cho CORS.
    web: section({ origin }),

    // DSN-1/DM-10: SESSION_TTL mặc định 24h.
    session: section({ ttl: duration.prefault('24h') }),
    // SPEC-1/R-12, DSN-1/DM-11: bốn tham số khóa tạm là mặc định cấu hình được (ngưỡng tài khoản 5, ngưỡng IP 20, cửa sổ 15 phút,
    // thời gian khóa 15 phút) cộng danh sách IP văn phòng.
    login: section({
      account_threshold: z.number().int().positive().default(5),
      source_threshold: z.number().int().positive().default(20),
      window: duration.prefault('15m'),
      lock_duration: duration.prefault('15m'),
      // SPEC-1/R-12: IP văn phòng dùng ngưỡng nguồn 100 thay cho source_threshold. Tùy chọn: owner cấp giá trị vào infra/config.
      office_ips: z.array(z.string().refine((value) => isIP(value) !== 0, 'phải là địa chỉ IP hợp lệ')).default([]),
    }),
    // DSN-1/CMP-10, DEC-13: địa chỉ gửi đã xác minh và region của SES cho cảnh báo vận hành. Tùy chọn vì owner cấp sau; thiếu một trong hai thì
    // không gửi được thư cảnh báo (sự cố vẫn được ghi, log báo chưa cấu hình).
    alerts: section({ from_address: z.email().optional(), ses_region: z.string().min(1).optional() }),
    // DSN-1/RZ-06, API-81, IC-07: audience và service account của token OIDC Pub/Sub gọi /internal/gmail/push. Bắt buộc: thiếu
    // một trong hai thì khởi động thất bại và nêu tên khóa (không để PubsubOidcGuard âm thầm từ chối mọi token).
    // PLAN-3/TK-51: topic là tên đầy đủ của Pub/Sub topic của users.watch (projects/<project>/topics/<topic>), bắt buộc: thiếu thì không có thư mới tới chỉ mục.
    gmail_push: section({ oidc_audience: z.string().min(1), oidc_service_account: z.email(), topic: z.string().min(1) }),
    // DSN-1/IC-07, RZ-64: khóa mail. signing_key_param là tên tham số SSM của khóa ký HMAC dùng chung cho link tải và Undo token
    // (giá trị bí mật không bao giờ nằm trong tệp, SPEC-4/R-05); temp_dir là thư mục đĩa tạm của bản tạm tệp đính kèm.
    mail: section({ signing_key_param: secretParameterName, temp_dir: z.string().min(1) }),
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
    // SPEC-2/R-02, DSN-1/RZ-23: allowed_domains bắt buộc, không mặc định (không domain nào là mặc định hợp lý của một môi trường).
    company: section({
      timezone: timezone.default('Asia/Ho_Chi_Minh'),
      allowed_domains: z.array(domain).min(1),
    }),
    // SPEC-4/R-17, DSN-1/DM-43, DEC-14: số ngày giữ log ở CloudWatch Logs, mặc định 90. Hạ tầng dựng nhóm log từ khóa này (infra/monitoring/render-log-group.mjs).
    logging: section({ retention_days: z.number().int().positive().default(90) }),
    // SPEC-2/R-15, DSN-1/RZ-36: directory_admin (Directory API mạo danh) và probe_mailboxes (luồng SPEC-2/R-07) bắt buộc, không mặc định.
    // DSN-1/DM-23: linked_mailboxes là LINKED_MAILBOXES (map địa chỉ admin sang hộp thư liên kết), tùy chọn: admin không có mục thì
    // SPEC-2/R-17 từ chối gửi thông báo. DSN-1/RZ-38: announce_concurrency là ANNOUNCE_CONCURRENCY, mặc định 5.
    // PLAN-3/TK-51, DSN-1/DEC-11: service_account là service account được cấp delegation (ký JWT bằng IAM Credentials signJwt), wif_audience là tên
    // provider của pool Workload Identity Federation, aws_region là region ký yêu cầu GetCallerIdentity của STS; cả ba bắt buộc, không mặc định
    // (giá trị của từng môi trường do owner điền vào tệp cấu hình, không có giá trị dùng chung).
    google: section({
      directory_admin: z.email(),
      probe_mailboxes: z.array(z.email()).min(1),
      service_account: z.email(),
      wif_audience: z.string().min(1),
      aws_region: z.string().min(1),
      linked_mailboxes: z.record(z.email(), z.email()).default({}),
      announce_concurrency: z.number().int().positive().default(5),
    }),

    // SPEC-4/R-24, DSN-1/RZ-100: tên môi trường nêu trong tiêu đề thư cảnh báo tài nguyên. Tùy chọn: thiếu thì worker lấy tiền tố `/<env>/` của
    // mail.signing_key_param (cùng cách suy env của job audit công tắc bằng chứng mời).
    environment: section({ name: z.string().min(1).optional() }),

    // SPEC-4/R-04: feature switch không đặt thì tắt; gỡ khỏi tệp thì tắt tính năng mà không đổi code.
    features: section({ mail_search: z.boolean().default(false) }),
  })
  .strict();

export type AppConfig = z.output<typeof configSchema>;
