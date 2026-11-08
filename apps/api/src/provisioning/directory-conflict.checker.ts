import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/errors/error-codes';
import { DirectoryClient } from '../google/directory.client';
import { GoogleNotFoundError } from '../google/google-errors';
import type { GoogleFlow } from '../google/google-flow';

// SPEC-2/R-03, DSN-1/RZ-24: mã lỗi 409 khi directory Google đã có bên giữ địa chỉ; `details.holder` nêu loại bên giữ.
export const DIRECTORY_CONFLICT_CODE = 'DIRECTORY_ADDRESS_CONFLICT';

export type DirectoryHolder = 'workspace_user' | 'workspace_user_alias' | 'group';

export interface DirectoryConflictRequest {
  address: string;
  // Chỉ đặt khi đây là lần gửi lại một alias đang setup incomplete (SPEC-2/R-03, R-04); `hubAddress` là địa chỉ hộp thư của hub dự định.
  resend?: { hubAddress: string };
}

const normalize = (address: string): string => address.trim().toLowerCase();

// Bộ kiểm không ghi: chỉ users.get và groups.get (Google nhận cả alias làm khóa user nên một users.get cũng tra ra alias của user), cộng members.list
// cho ngoại lệ gửi lại. Không đọc cơ sở dữ liệu: tài khoản đã xóa không còn dòng (DSN-1/DM-04) và bản ghi deleted cũ không chặn tạo lại; điều
// quyết định là Google còn ai giữ địa chỉ hay không. Giả định: user hay group đã xóa ở Directory trả 404 (không dùng showDeleted), nên 404 nghĩa là
// không ai giữ. Mọi lỗi khác của Google đi tiếp nguyên vẹn, không bao giờ coi là trống. Lỗi 409 chỉ mang loại bên giữ, không mang địa chỉ chính
// của user chủ alias hay thành viên của group.
@Injectable()
export class DirectoryConflictChecker {
  constructor(@Inject(DirectoryClient) private readonly directory: Pick<DirectoryClient, 'getUser' | 'getGroup' | 'listMembers'>) {}

  async assertAddressFree(flow: GoogleFlow, request: DirectoryConflictRequest): Promise<void> {
    const address = normalize(request.address);

    const user = await this.findOrNull(() => this.directory.getUser(flow, address));
    if (user !== null) throw conflict(normalize(user.primaryEmail) === address ? 'workspace_user' : 'workspace_user_alias', address);

    const group = await this.findOrNull(() => this.directory.getGroup(flow, address));
    if (group === null) return;
    // SPEC-2/R-03: ngoại lệ duy nhất, group mang đúng địa chỉ của chính alias đang gửi lại và hub dự định đã là thành viên.
    if (request.resend !== undefined && normalize(group.email) === address && (await this.hasMember(flow, address, request.resend.hubAddress))) return;
    throw conflict('group', address);
  }

  private async hasMember(flow: GoogleFlow, groupKey: string, memberAddress: string): Promise<boolean> {
    const wanted = normalize(memberAddress);
    return (await this.directory.listMembers(flow, groupKey)).some((member) => normalize(member.email) === wanted);
  }

  private async findOrNull<T>(read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return null;
      throw error;
    }
  }
}

// DSN-1/RZ-24, SPEC-6/AC-62: 409 nêu tên địa chỉ đang xung đột (địa chỉ đã chuẩn hóa) cùng loại bên giữ.
const conflict = (holder: DirectoryHolder, address: string): AppError => new AppError(DIRECTORY_CONFLICT_CODE, 409, { holder, address });
