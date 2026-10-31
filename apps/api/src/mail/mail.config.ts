import type { AppConfig } from '../common/config/config.schema';

export interface MailConfig {
  // Tên tham số SSM chứa khóa ký HMAC của link tải (DSN-1/RZ-64) và Undo token; giá trị đọc bằng loadSecrets lúc khởi động.
  signingKeyParam: string;
  // Thư mục đĩa tạm của bản tạm tệp đính kèm (DSN-1/RZ-64).
  tempDir: string;
  // Audience và service account của token OIDC mà Pub/Sub push gửi tới /internal/gmail/push (DSN-1/API-81).
  pushAudience: string;
  pushServiceAccount: string;
}

export function readMailConfig(config: AppConfig): MailConfig {
  return {
    signingKeyParam: config.mail.signing_key_param,
    tempDir: config.mail.temp_dir,
    pushAudience: config.gmail_push.oidc_audience,
    pushServiceAccount: config.gmail_push.oidc_service_account,
  };
}
