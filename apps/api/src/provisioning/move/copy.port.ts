// SPEC-2/R-19, DSN-1/RZ-40: chép mail, lịch và file của alias từ hub cũ sang hub đích khi chuyển hub. Bản thật do PLAN của Mail, Calendar, Drive cấp
// (PLAN-3 mục Notes); ở đây chỉ có cổng và bản giả cho test.
export interface CopyRequest {
  accountId: string;
  address: string;
  fromHubAddress: string;
  toHubAddress: string;
}

export interface CopyResult {
  // Từng phần chưa chép được (rỗng khi chép đủ); lần chuyển ghi vào kết quả của alias.
  uncopied: string[];
}

export interface CopyPort {
  copy(request: CopyRequest): Promise<CopyResult>;
}

export const COPY_PORT = Symbol('COPY_PORT');

export interface AliasData {
  mail: string[];
  events: string[];
  files: string[];
}

const keyOf = (hub: string, address: string): string => `${hub.toLowerCase()}|${address.toLowerCase()}`;

// Bản giả trong bộ nhớ: dữ liệu của từng alias theo hub. `onCopy` (tùy chọn) chạy trước khi chép, để test quan sát trạng thái lúc chép.
export class InMemoryCopyPort implements CopyPort {
  private readonly store = new Map<string, AliasData>();
  onCopy: ((request: CopyRequest) => Promise<void>) | undefined;

  reset(): void {
    this.store.clear();
    this.onCopy = undefined;
  }

  seed(hub: string, address: string, data: AliasData): void {
    this.store.set(keyOf(hub, address), { mail: [...data.mail], events: [...data.events], files: [...data.files] });
  }

  itemsAt(hub: string, address: string): AliasData | undefined {
    return this.store.get(keyOf(hub, address));
  }

  async copy(request: CopyRequest): Promise<CopyResult> {
    await this.onCopy?.(request);
    const source = this.store.get(keyOf(request.fromHubAddress, request.address));
    if (source !== undefined) this.seed(request.toHubAddress, request.address, source);
    return { uncopied: [] };
  }
}
