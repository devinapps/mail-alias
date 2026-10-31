import { Inject, Injectable } from '@nestjs/common';
import { DirectoryClient } from '../../google/directory.client';
import { GmailMailClient } from '../../google/gmail-mail.client';
import type { GoogleFlow } from '../../google/google-flow';
import { ReadBackTimeoutError, googleErrorInfo } from '../../google/read-back';

// PLAN-3/TK-18, SPEC-2/R-09, DSN-1/RZ-30: hỏi Google (không đọc cơ sở dữ liệu) cái gì đang tồn tại cho một địa chỉ alias khi xóa. Quyết định
// gỡ gì chỉ dựa vào câu trả lời của Google, không dựa vào vai trò hay bản ghi cấu hình của tài khoản; người gọi chỉ đưa địa chỉ và danh
// sách hub của môi trường. Không giữ và không log token hay thân phản hồi của Google.

// Khớp enum `resource` của cleanup_leftover (DSN-1/DM-20).
export type CleanupResourceKind = 'group' | 'plain_alias' | 'send_as' | 'linked_google_account';

export interface CleanupResource {
  resource: CleanupResourceKind;
  // Chuỗi định danh đúng một tài nguyên theo DSN-1/DM-20: group và tài khoản liên kết là địa chỉ của chúng; plain_alias và send_as là
  // `<địa chỉ hub chứa tài nguyên>/<địa chỉ alias>`. Người gọi ghi thẳng chuỗi này vào cleanup_leftover.detail.
  detail: string;
  // Địa chỉ alias (đã chuẩn hóa chữ thường) và hub chứa tài nguyên (chỉ plain_alias và send_as).
  address: string;
  hub?: string;
}

// Tài nguyên chưa được xác nhận là đã mất, kèm lỗi cuối (chỉ mã Google hoặc tên lỗi, không có thân phản hồi).
export interface CleanupLeftover extends CleanupResource {
  lastError: string;
}

export interface CleanupListing {
  // Tài nguyên Google xác nhận đang tồn tại: cần gỡ.
  resources: CleanupResource[];
  // Tài nguyên mà hỏi Google bị lỗi nên chưa biết còn hay không: không bao giờ tính là đã mất, người gọi coi như phần còn sót.
  unverified: CleanupLeftover[];
}

export interface CleanupListRequest {
  flow: GoogleFlow;
  address: string;
  // Mọi hub của môi trường: plain alias được tìm trên từng hub (một alias có thể còn trên hai hub sau một lần chuyển hub lỗi, SPEC-2/R-19).
  hubs: readonly string[];
  // Hub mà alias thuộc, nơi send-as được tìm; bỏ trống khi không có hub (login admin).
  aliasHub?: string;
}

export const describeCleanupError = (error: unknown): string => {
  const info = googleErrorInfo(error);
  if (info !== undefined) return `Google ${info.status} ${info.reason}`;
  // Thông điệp của lỗi hết hạn đọc lại do app dựng (tên bước và số giây), không chứa dữ liệu của Google.
  if (error instanceof ReadBackTimeoutError) return error.message;
  return error instanceof Error ? error.name : 'error';
};

const isNotFound = (error: unknown): boolean => googleErrorInfo(error)?.status === 404;

@Injectable()
export class ResourceLister {
  constructor(
    @Inject(DirectoryClient) private readonly directory: Pick<DirectoryClient, 'getGroup' | 'getUser' | 'listUserAliases'>,
    @Inject(GmailMailClient) private readonly mail: Pick<GmailMailClient, 'listSendAs'>,
  ) {}

  // Thứ tự cố định: group, plain alias theo thứ tự hub, send-as, tài khoản liên kết.
  async list(request: CleanupListRequest): Promise<CleanupListing> {
    const address = request.address.trim().toLowerCase();
    const listing: CleanupListing = { resources: [], unverified: [] };
    const { flow } = request;

    await this.probe(listing, { resource: 'group', detail: address, address }, async () => {
      const group = await this.directory.getGroup(flow, address);
      // Group nhận cả alias của group làm khóa: chỉ tính group mang đúng địa chỉ này, không gỡ nhầm group khác.
      return group.email.toLowerCase() === address;
    });

    for (const hub of request.hubs) {
      await this.probe(listing, { resource: 'plain_alias', detail: `${hub}/${address}`, address, hub }, async () =>
        (await this.directory.listUserAliases(flow, hub)).some((entry) => entry.alias.toLowerCase() === address),
      );
    }

    if (request.aliasHub !== undefined) {
      const hub = request.aliasHub;
      await this.probe(listing, { resource: 'send_as', detail: `${hub}/${address}`, address, hub }, async () =>
        (await this.mail.listSendAs({ flow, mailbox: hub })).some((entry) => entry.sendAsEmail.toLowerCase() === address),
      );
    }

    await this.probe(listing, { resource: 'linked_google_account', detail: address, address }, async () => {
      // users.get nhận cả alias làm khóa: user tìm ra bằng alias của hub có địa chỉ chính khác nên không phải tài khoản liên kết.
      const user = await this.directory.getUser(flow, address);
      return user.primaryEmail.toLowerCase() === address;
    });

    return listing;
  }

  // `exists` hỏi Google; 404 nghĩa là không có, lỗi khác nghĩa là chưa biết.
  private async probe(listing: CleanupListing, resource: CleanupResource, exists: () => Promise<boolean>): Promise<void> {
    try {
      if (await exists()) listing.resources.push(resource);
    } catch (error) {
      if (isNotFound(error)) return;
      listing.unverified.push({ ...resource, lastError: describeCleanupError(error) });
    }
  }
}
