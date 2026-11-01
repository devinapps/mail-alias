import type { LegacyItemScanner } from '../legacy/dynamodb-account-source';

// DSN-1/DEC-17: cổng đọc app cũ, chỉ đọc (chỉ có `read`). Hình dạng khớp bảng hub, account và cleanup_leftover của app mới.
export type OldAliasState = 'enabled' | 'disabled' | 'cleanup_pending';
// Khớp enum `resource` của cleanup_leftover; lệnh migrate dựng `detail` theo DSN-1/DM-20 từ địa chỉ alias và hub.
export type OldLeftover = 'group' | 'plain_alias' | 'send_as';

export interface OldHub {
  address: string;
  state: 'enabled' | 'disabled';
}

export interface OldAlias {
  address: string;
  displayName: string;
  role: 'alias' | 'admin';
  passwordHash: string;
  hubAddress: string | null;
  state: OldAliasState;
  // Phần còn sót ở app cũ của alias clean-up pending (SPEC-2/X-18).
  leftovers: OldLeftover[];
}

export interface OldApp {
  hubs: OldHub[];
  aliases: OldAlias[];
}

export interface OldAppReader {
  read(): Promise<OldApp>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const LEFTOVERS: readonly string[] = ['group', 'plain_alias', 'send_as'];

// Bản ghi theo mã app cũ như `DynamoAccountSource` (alias_email, display_name, password_hash, hub_account, is_admin). Tên hai thuộc tính trạng thái
// (`disabled`, `cleanup_pending` kèm `cleanup_leftover`) là GIẢ ĐỊNH chờ owner cấp cấu trúc dòng thật (PLAN-3/TK-38). Hub lấy từ các `hub_account`
// khác nhau của alias; chưa biết app cũ có bảng hub riêng, nên hub cũ không còn alias nào sẽ không được chuyển.
export class DynamoOldAppReader implements OldAppReader {
  constructor(
    private readonly scanner: LegacyItemScanner,
    private readonly table: string,
  ) {}

  async read(): Promise<OldApp> {
    const items = await this.scanner.scan(this.table);
    const hubs = new Set<string>();
    const aliases = items.map((item): OldAlias => {
      const address = text(item.alias_email);
      if (address === '') throw new Error('Bản ghi aliases không có alias_email');
      const hub = text(item.hub_account);
      if (hub !== '') hubs.add(hub);
      const leftovers = Array.isArray(item.cleanup_leftover)
        ? item.cleanup_leftover.filter((entry): entry is OldLeftover => typeof entry === 'string' && LEFTOVERS.includes(entry))
        : [];
      return {
        address,
        displayName: text(item.display_name),
        role: item.is_admin === true ? 'admin' : 'alias',
        passwordHash: text(item.password_hash),
        hubAddress: hub === '' ? null : hub,
        state: item.cleanup_pending === true ? 'cleanup_pending' : item.disabled === true ? 'disabled' : 'enabled',
        leftovers,
      };
    });
    return { hubs: [...hubs].map((address) => ({ address, state: 'enabled' as const })), aliases };
  }
}
