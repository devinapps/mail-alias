import { Inject, Injectable } from '@nestjs/common';
import { DirectoryClient } from '../google/directory.client';
import { GOOGLE_FLOW } from '../google/google-flow';

export interface HubLoad {
  // Số địa chỉ chuyển về hub: group có hub là thành viên cộng plain alias của hub.
  count: number;
  // Tập địa chỉ (lowercase) đã đếm, để đếm chỗ giữ không cộng lần hai `move_source` của địa chỉ còn trong tải (DSN-1/RZ-25 bước 3).
  addresses: ReadonlySet<string>;
}

const normalize = (address: string): string => address.trim().toLowerCase();

// SPEC-2/R-12, DSN-1/RZ-33: tải dùng để quyết định đọc ngay từ Google (groups.list userKey=hub và users.aliases.list của hub), không bao giờ đọc
// hub.stored_load. Không giữ trạng thái, không cache: mỗi lần gọi là một lần đọc mới. Lỗi của Google đi tiếp nguyên vẹn, không có tải thay thế.
@Injectable()
export class HubLoadReader {
  constructor(@Inject(DirectoryClient) private readonly directory: Pick<DirectoryClient, 'listGroups' | 'listUserAliases'>) {}

  async read(hubAddress: string): Promise<HubLoad> {
    const flow = GOOGLE_FLOW.hub;
    const [groups, aliases] = await Promise.all([this.directory.listGroups(flow, { userKey: hubAddress }), this.directory.listUserAliases(flow, hubAddress)]);
    const addresses = new Set([...groups.map((group) => group.email), ...aliases.map((alias) => alias.alias)].map(normalize));
    return { count: addresses.size, addresses };
  }
}
