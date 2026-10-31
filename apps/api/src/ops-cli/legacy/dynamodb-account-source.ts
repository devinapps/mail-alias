import type { LegacyAccount, LegacyAccountSource } from './legacy-account-source';

// Chỉ đọc (DSN-1/DEC-17): cổng hẹp chỉ có `scan`, nên bộ đọc không thể ghi vào DynamoDB của app cũ. Bộ dựng thật bọc
// `ScanCommand` của AWS SDK (thêm dependency và cấp quyền đọc là việc của owner, Notes của PLAN-2/TK-26).
export interface LegacyItemScanner {
  scan(table: string): Promise<Record<string, unknown>[]>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

// Hình dạng bản ghi theo mã app cũ (lambda/storage.js `writeAlias`, lambda/index.js): khóa `alias_email`, `display_name`,
// `password_hash`, `hub_account` (địa chỉ hub, có thể vắng) và `is_admin` (chỉ `=== true` mới là admin). App cũ không có
// trạng thái tắt và không có cờ phải đổi mật khẩu, nên mọi tài khoản chuyển sang là `enabled` và `mustChangePassword = false`.
// SPEC-1/R-20: băm lấy nguyên văn; băm vắng thành chuỗi rỗng để `hash-format-report` và bước chuẩn bị nhìn thấy.
export class DynamoAccountSource implements LegacyAccountSource {
  constructor(
    private readonly scanner: LegacyItemScanner,
    private readonly table: string,
  ) {}

  async list(): Promise<LegacyAccount[]> {
    const items = await this.scanner.scan(this.table);
    return items.map((item) => {
      const address = text(item.alias_email);
      if (address === '') throw new Error('Bản ghi aliases không có alias_email');
      const hub = text(item.hub_account);
      return {
        address,
        displayName: text(item.display_name),
        role: item.is_admin === true ? 'admin' : 'alias',
        state: 'enabled',
        passwordHash: text(item.password_hash),
        mustChangePassword: false,
        hubAddress: hub === '' ? null : hub,
      };
    });
  }
}
