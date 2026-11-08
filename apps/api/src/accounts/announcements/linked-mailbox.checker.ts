import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../../common/config/config.module';
import type { AppConfig } from '../../common/config/config.schema';
import { AppError } from '../../common/errors/error-codes';
import { PG_POOL } from '../../db/db.module';
import { DirectoryClient } from '../../google/directory.client';
import { GoogleNotFoundError } from '../../google/google-errors';
import { GoogleAuthService } from '../../google/google-auth.service';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { GOOGLE_SCOPES } from '../../google/scopes';

// SPEC-2/R-17, SPEC-2/DF-09, DSN-1/DM-23: hộp thư liên kết của admin chỉ đọc từ cấu hình (google.linked_mailboxes = LINKED_MAILBOXES); lớp này không có
// thao tác ghi nào và không route nào gọi tới việc đặt hay sửa nó.
export const LINKED_MAILBOX_UNUSABLE = 'LINKED_MAILBOX_UNUSABLE';

export type LinkedMailboxReason =
  | 'not_configured'
  | 'is_probe'
  | 'is_hub'
  | 'is_alias'
  | 'not_staff_mailbox'
  | 'no_licence'
  | 'not_impersonable'
  | 'directory_unavailable';

// Mỗi lý do kèm cách sửa (SPEC-2/AC-53: "nêu lý do và cách sửa"). Chữ không mang địa chỉ nào.
const MESSAGES: Readonly<Record<LinkedMailboxReason, { why: string; fix: string }>> = {
  not_configured: {
    why: 'Admin chưa có hộp thư liên kết.',
    fix: 'Nhờ người vận hành đặt hộp thư nhân viên cho admin này trong khóa LINKED_MAILBOXES của cấu hình môi trường rồi khởi động lại ứng dụng.',
  },
  is_probe: {
    why: 'Hộp thư liên kết đang là hộp thư kiểm tra.',
    fix: 'Đổi mục LINKED_MAILBOXES của admin này sang một hộp thư nhân viên khác hộp thư kiểm tra rồi khởi động lại ứng dụng.',
  },
  is_hub: {
    why: 'Hộp thư liên kết đang là hộp thư hub.',
    fix: 'Đổi mục LINKED_MAILBOXES của admin này sang một hộp thư nhân viên không phải hub rồi khởi động lại ứng dụng.',
  },
  is_alias: {
    why: 'Hộp thư liên kết đang là alias.',
    fix: 'Đổi mục LINKED_MAILBOXES của admin này sang hộp thư chính của một nhân viên, không phải alias, rồi khởi động lại ứng dụng.',
  },
  not_staff_mailbox: {
    why: 'Hộp thư liên kết không phải hộp thư nhân viên có trong Google Workspace.',
    fix: 'Sửa mục LINKED_MAILBOXES của admin này thành địa chỉ chính của một hộp thư nhân viên đang có rồi khởi động lại ứng dụng.',
  },
  no_licence: {
    why: 'Hộp thư liên kết không còn licence hoặc đang bị khóa.',
    fix: 'Cấp lại licence và mở khóa hộp thư này trong Google Workspace, hoặc đổi mục LINKED_MAILBOXES sang hộp thư khác.',
  },
  not_impersonable: {
    why: 'Ứng dụng không mạo danh được hộp thư liên kết.',
    fix: 'Kiểm tra domain-wide delegation của service account (scope gửi thư) cho hộp thư này rồi thử lại.',
  },
  directory_unavailable: {
    why: 'Chưa kiểm được hộp thư liên kết vì Google không trả lời.',
    fix: 'Thử lại sau ít phút; nếu vẫn lỗi, kiểm tra tình trạng delegation ở màn hình sức khỏe.',
  },
};

export type LinkedMailboxCheck = { ok: true; mailbox: string } | { ok: false; reason: LinkedMailboxReason };

const lower = (value: string): string => value.toLowerCase();

// Lỗi từ chối gửi (SPEC-2/R-17, SPEC-6/R-22): 422 theo DSN-1/API-56 (không trùng 409 ANNOUNCEMENT_IN_PROGRESS) với mã riêng, details {reason, message, fix}; không bao giờ rơi về địa chỉ hub.
export const linkedMailboxRejected = (reason: LinkedMailboxReason): AppError =>
  new AppError(LINKED_MAILBOX_UNUSABLE, 422, { reason, message: MESSAGES[reason].why, fix: MESSAGES[reason].fix });

@Injectable()
export class LinkedMailboxChecker {
  private readonly byAdmin: ReadonlyMap<string, string>;
  private readonly probe: ReadonlySet<string>;

  constructor(
    @Inject(CONFIG) config: AppConfig,
    @Inject(PG_POOL) private readonly pool: Pick<Pool, 'query'>,
    @Inject(DirectoryClient) private readonly directory: Pick<DirectoryClient, 'getUser'>,
    @Inject(GoogleAuthService) private readonly auth: Pick<GoogleAuthService, 'getAccessToken'>,
  ) {
    this.byAdmin = new Map(Object.entries(config.google.linked_mailboxes).map(([admin, mailbox]) => [lower(admin.trim()), mailbox.trim()]));
    this.probe = new Set(config.google.probe_mailboxes.map((address) => lower(address.trim())));
  }

  // Các admin có mục trong cấu hình (cho kiểm lúc khởi động).
  configuredAdmins(): string[] {
    return [...this.byAdmin.keys()];
  }

  // SPEC-2/R-17: kiểm hợp lệ, rẻ trước đắt sau; kết quả không đạt luôn có đúng một lý do.
  async check(adminAddress: string): Promise<LinkedMailboxCheck> {
    const mailbox = this.byAdmin.get(lower(adminAddress.trim()));
    if (mailbox === undefined) return { ok: false, reason: 'not_configured' };
    const address = lower(mailbox);
    if (this.probe.has(address)) return { ok: false, reason: 'is_probe' };
    if (await this.exists('SELECT address FROM hub WHERE lower(address) = $1', address)) return { ok: false, reason: 'is_hub' };
    if (await this.exists("SELECT address FROM account WHERE role = 'alias' AND lower(address) = $1", address)) return { ok: false, reason: 'is_alias' };
    let user;
    try {
      user = await this.directory.getUser(GOOGLE_FLOW.linked_mailbox, mailbox);
    } catch (error) {
      return { ok: false, reason: error instanceof GoogleNotFoundError ? 'not_staff_mailbox' : 'directory_unavailable' };
    }
    // Directory nhận cả alias làm khóa: địa chỉ chính khác địa chỉ đã cấu hình nghĩa là cấu hình đang trỏ vào một alias của Google.
    if (lower(user.primaryEmail) !== address) return { ok: false, reason: 'is_alias' };
    if (user.isMailboxSetup !== true || user.suspended === true) return { ok: false, reason: 'no_licence' };
    // SPEC-2/R-15: cổng mạo danh cấp hộp thư này chỉ trong luồng gửi thông báo; token mới để thấy ngay khi delegation bị gỡ.
    try {
      await this.auth.getAccessToken({ flow: GOOGLE_FLOW.linked_mailbox, mailbox, scope: GOOGLE_SCOPES.gmail_send, fresh: true });
    } catch {
      return { ok: false, reason: 'not_impersonable' };
    }
    return { ok: true, mailbox };
  }

  // Mỗi lần gửi: trả hộp thư dùng để gửi, hoặc ném lỗi 422 nêu lý do và cách sửa.
  async assertSendable(adminAddress: string): Promise<string> {
    const result = await this.check(adminAddress);
    if (!result.ok) throw linkedMailboxRejected(result.reason);
    return result.mailbox;
  }

  private async exists(sql: string, address: string): Promise<boolean> {
    return (await this.pool.query(sql, [address])).rows.length > 0;
  }
}
