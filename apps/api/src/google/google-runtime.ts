import type { Pool } from 'pg';
import type { AppConfig } from '../common/config/config.schema';
import { createFederatedTokenProvider } from './federated-token';
import type { GoogleModuleOptions } from './google.module';

// PLAN-3/TK-51, DSN-1/DEC-11, DSN-1/IC-07: nối Google vào ứng dụng đang chạy. Tùy chọn của GoogleModule đọc từ cấu hình môi trường (CONFIG) lúc
// khởi tạo module, không phải lúc nạp tệp, vì tệp cấu hình chỉ nạp được khi ứng dụng khởi động.

// Chỉ test ghi đè: nhà cung cấp federatedToken thay cho WIF thật, fetch của TokenProvider (IAM Credentials và đổi token) và địa chỉ gốc Gmail.
// Không có thì ứng dụng chạy với WIF và Google thật.
export const GOOGLE_RUNTIME_OVERRIDES = Symbol('GOOGLE_RUNTIME_OVERRIDES');

export interface GoogleRuntimeOverrides {
  federatedToken?: () => Promise<string>;
  fetch?: typeof fetch;
  gmailBaseUrl?: string;
}

// DSN-1/RZ-36, SPEC-4/R-06: hub của môi trường là mọi dòng của bảng hub (không lọc trạng thái: hub nào do admin thêm sau khi kiểm thì thuộc môi trường),
// đọc lại mỗi lần cổng mạo danh hỏi để hub vừa gỡ mất quyền ngay.
export function hubAddressesFrom(pool: Pick<Pool, 'query'>): () => Promise<string[]> {
  return async () => (await pool.query<{ address: string }>('SELECT address FROM hub')).rows.map((row) => row.address);
}

export function googleOptionsFromConfig(config: AppConfig, pool: Pick<Pool, 'query'>, overrides: GoogleRuntimeOverrides = {}): GoogleModuleOptions {
  const { google } = config;
  return {
    serviceAccount: google.service_account,
    // DSN-1/DEC-11: mỗi lần xin đổi lại từ role IAM của EC2, không lưu token.
    federatedToken: overrides.federatedToken ?? createFederatedTokenProvider({ audience: google.wif_audience, region: google.aws_region }),
    hubAddresses: hubAddressesFrom(pool),
    directoryAdmin: google.directory_admin,
    probeMailboxes: google.probe_mailboxes,
    // DSN-1/DM-23: LINKED_MAILBOXES là map admin sang hộp thư liên kết; cổng mạo danh chỉ cần các hộp thư liên kết.
    linkedMailboxes: Object.values(google.linked_mailboxes),
  };
}
