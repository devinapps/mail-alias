import { z } from 'zod';

// Khoảng thời gian trong tệp YAML viết kèm đơn vị ("15m", "24h"); sau khi đọc là số giây.
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86_400 } as const;

const duration = z
  .string()
  .regex(/^[1-9]\d*[smhd]$/, 'phải có dạng số kèm đơn vị s, m, h hoặc d (ví dụ 15m, 24h)')
  .transform((value) => Number(value.slice(0, -1)) * UNIT_SECONDS[value.slice(-1) as keyof typeof UNIT_SECONDS]);

const bytes = (fallback: number) => z.number().int().positive().default(fallback);

// Mục vắng mặt coi như {} để khóa bắt buộc bên trong báo thiếu theo tên đầy đủ (ví dụ ops.mailbox).
const section = <T extends z.ZodRawShape>(shape: T) =>
  z.preprocess((value) => value ?? {}, z.object(shape));

// SPEC-4/R-04, DSN-1/RZ-80: schema của tệp cấu hình theo môi trường (DSN-1/DM-37).
export const configSchema = z.object({
  // Khóa bắt buộc, không có mặc định: không mặc định nào trỏ tới một hộp thư hay một người cụ thể.
  ops: section({ mailbox: z.email() }),
  // DSN-1/DM-45: bắt buộc, không có giá trị mặc định (owner chốt sau khi đo ở staging).
  release: section({ lock_stale_after: duration }),
  // DSN-1/RZ-89: origin web của môi trường, dùng cho CORS.
  web: section({ origin: z.url() }),

  // DSN-1/DM-10: SESSION_TTL mặc định 24h.
  session: section({ ttl: duration.prefault('24h') }),
  // DSN-1/RZ-93: giới hạn body của request qua backend (trả 413 khi vượt).
  http: section({ body_limit_bytes: bytes(1_048_576) }),
  // DSN-1/DM-38..DM-41
  limits: section({
    attachment_per_mail_bytes: bytes(26_214_400),
    drive_upload_bytes: bytes(268_435_456),
    unsent_upload_per_alias_bytes: bytes(52_428_800),
    drive_quota_per_alias_bytes: bytes(10_737_418_240),
  }),
  // DSN-1/DM-44
  company: section({ timezone: z.string().min(1).default('Asia/Ho_Chi_Minh') }),

  // SPEC-4/R-04: feature switch không đặt thì tắt; gỡ khỏi tệp thì tắt tính năng mà không đổi code.
  features: section({ mail_search: z.boolean().default(false) }),
});

export type AppConfig = z.output<typeof configSchema>;
