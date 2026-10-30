// Cổng đọc tài khoản của app cũ (DSN-1/RZ-20). Bộ chuyển DynamoDB thật là việc của PLAN-2/TK-26 (cần quyền đọc của owner); lệnh và test dùng cổng này.
export interface LegacyAccount {
  address: string;
  displayName: string;
  role: 'alias' | 'admin';
  state: 'enabled' | 'disabled';
  passwordHash: string;
  mustChangePassword: boolean;
  // Địa chỉ hub của alias (đã có trong bảng hub); admin không có hub.
  hubAddress: string | null;
}

export interface LegacyAccountSource {
  list(): Promise<LegacyAccount[]>;
}
