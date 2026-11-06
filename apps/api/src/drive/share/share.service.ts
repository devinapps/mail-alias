import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { DriveApiError, type DrivePermission, type DriveRef } from '../../google/drive.client';
import type { DriveReadService } from '../drive-read.service';
import type { ShareMailer } from './share-mailer';

export const SHARE_ROLES = ['reader', 'commenter', 'writer'] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];

export interface Permission {
  id: string;
  email: string | null;
  role: string;
  isOwner: boolean;
}
export interface PermissionList {
  permissions: Permission[];
  emailSent: boolean;
}

// fixtures/drive-share.same-hub.response.json
const SAME_HUB_MESSAGE = 'Không chia sẻ được cho alias cùng hộp thư hub; chưa có gì được chia sẻ.';
const NOT_APPLIED_MESSAGE = 'Drive đã nhận nhưng chưa áp dụng thay đổi.';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sameHub = (): AppError => new AppError('SAME_HUB_ALIAS', 409, { message: SAME_HUB_MESSAGE });
const notApplied = (): AppError => new AppError('NOT_APPLIED', 502, { message: NOT_APPLIED_MESSAGE });
const invalid = (): AppError => new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);

interface Sharer {
  address: string;
  displayName: string;
  hubAddress: string;
}

// DSN-3/CMP-07: chia sẻ, xem và gỡ quyền (API-13). Mọi thao tác theo id đi qua loadOwnItem (SPEC-9/R-03).
export class ShareService {
  constructor(
    private readonly reads: DriveReadService,
    private readonly pool: Pool,
    private readonly mailer: ShareMailer,
  ) {}

  async list(accountId: string, id: string): Promise<PermissionList> {
    const { own } = await this.reads.loadOwnItem(accountId, id);
    return { permissions: await this.read(own.ref, id), emailSent: false };
  }

  async share(accountId: string, id: string, input: { email: string; role: string; note?: string }): Promise<PermissionList> {
    // SPEC-9/R-13: vai trò hay địa chỉ sai bị từ chối trước khi đổi gì.
    const email = input.email.trim().toLowerCase();
    if (!(SHARE_ROLES as readonly string[]).includes(input.role) || !EMAIL.test(email)) throw invalid();
    // SPEC-9/R-14: hub hay alias cùng hub bị từ chối trước khi gọi Google.
    const sharer = await this.sharer(accountId);
    if (email === sharer.hubAddress.toLowerCase() || (await this.isHubAlias(accountId, email))) throw sameHub();

    const { file, own } = await this.reads.loadOwnItem(accountId, id);
    const created = await this.reads.drive().createPermission(own.ref, id, { role: input.role as ShareRole, emailAddress: email });
    // SPEC-9/R-14: mục Google trả về là của chủ sở hữu hay hub thì không bao giờ ghi nhận là quyền mới.
    if (created.role === 'owner' || (created.emailAddress ?? '').toLowerCase() === sharer.hubAddress.toLowerCase()) throw sameHub();

    // SPEC-9/R-06: đọc lại; không thấy quyền mới với vai trò đã xin → 502, không gửi thư.
    const raw = await this.reads.drive().listPermissions(own.ref, id);
    const saved = raw.find((p) => p.id === created.id && p.role === input.role && p.role !== 'owner');
    if (saved === undefined) throw notApplied();

    // SPEC-9/R-13: thư từ địa chỉ alias tới địa chỉ Drive đã lưu; lỗi gửi thì báo riêng (emailSent=false).
    const emailSent = await this.mailer.send({
      ref: own.ref,
      alias: { address: sharer.address, displayName: sharer.displayName },
      to: saved.emailAddress ?? email,
      fileId: id,
      fileName: file.name ?? '',
      role: input.role,
      note: input.note ?? '',
    });
    return { permissions: present(raw), emailSent };
  }

  // SPEC-9/R-13: gỡ theo id quyền; quyền đã mất coi là thành công; quyền chủ lưu trữ không gỡ được.
  async remove(accountId: string, id: string, permissionId: string): Promise<PermissionList> {
    const { own } = await this.reads.loadOwnItem(accountId, id);
    const before = await this.reads.drive().listPermissions(own.ref, id);
    if (before.some((p) => p.id === permissionId && p.role === 'owner')) throw invalid();
    try {
      await this.reads.drive().deletePermission(own.ref, id, permissionId);
    } catch (error) {
      if (!(error instanceof DriveApiError && error.status === 404)) throw error;
    }
    const after = await this.reads.drive().listPermissions(own.ref, id);
    // SPEC-9/R-06: đọc lại vẫn còn → 502.
    if (after.some((p) => p.id === permissionId)) throw notApplied();
    return { permissions: present(after), emailSent: false };
  }

  private async read(ref: DriveRef, id: string): Promise<Permission[]> {
    return present(await this.reads.drive().listPermissions(ref, id));
  }

  private async sharer(accountId: string): Promise<Sharer> {
    const result = await this.pool.query<{ address: string; display_name: string; hub_address: string }>(
      'SELECT a.address, a.display_name, h.address AS hub_address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1',
      [accountId],
    );
    const row = result.rows[0];
    if (row === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return { address: row.address, displayName: row.display_name, hubAddress: row.hub_address };
  }

  private async isHubAlias(accountId: string, email: string): Promise<boolean> {
    const result = await this.pool.query(
      'SELECT 1 FROM account a JOIN account me ON me.hub_id = a.hub_id WHERE me.id = $1 AND lower(a.address) = $2 LIMIT 1',
      [accountId, email],
    );
    return result.rowCount !== null && result.rowCount > 0;
  }
}

// SPEC-9/R-04, R-13: chủ lưu trữ (hub) không lộ địa chỉ, đứng cuối.
function present(raw: DrivePermission[]): Permission[] {
  const entries = raw.map((p) => (p.role === 'owner' ? { id: p.id, email: null, role: p.role, isOwner: true } : { id: p.id, email: p.emailAddress ?? null, role: p.role, isOwner: false }));
  return [...entries.filter((p) => !p.isOwner), ...entries.filter((p) => p.isOwner)];
}
