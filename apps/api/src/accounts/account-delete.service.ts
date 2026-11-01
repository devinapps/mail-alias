import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { SessionRepository } from '../auth/session.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { type Tx, withTransaction } from '../db/transaction';
import { GOOGLE_FLOW } from '../google/google-flow';
import { AddressLock } from '../provisioning/address-lock';
import { ResourceLister, type CleanupLeftover, type CleanupListing, type CleanupResource, type CleanupResourceKind } from '../provisioning/cleanup/resource-lister';
import { ResourceRemover } from '../provisioning/cleanup/resource-remover';
import { normalizeAddress } from './account.repository';
import { assertAnotherAdminEnabled } from './admin-guard-lock';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mã lỗi do người làm đặt (DSN-1/API-37): thiếu hay sai X-Confirm-Address (400), xóa chính mình (409).
export const CONFIRM_ADDRESS_CODE = 'CONFIRM_ADDRESS';
export const CANNOT_DELETE_SELF = 'CANNOT_DELETE_SELF';

// DSN-1/RZ-29: CMP-12 dọn mọi tệp tạm của alias (tệp đĩa trước rồi dòng bảng staged_file) vì khóa ngoại của bảng đó là RESTRICT. Hiện thực thuộc PLAN-4.
// Cổng được gọi trong giao dịch xóa cứng, trước DELETE account, nên lỗi của nó hủy cả giao dịch. Chưa có hiện thực thì bỏ qua (khóa ngoại vẫn chặn nếu còn dòng).
export interface StagedFileCleaner {
  removeAllForAlias(aliasId: string, tx: Tx): Promise<void>;
}
export const STAGED_FILE_CLEANER = Symbol('STAGED_FILE_CLEANER');

export interface LeftoverItem {
  resource: CleanupResourceKind;
  detail: string;
  last_error: string | null;
}

export type DeleteAccountResult = { deleted: true } | { state: 'cleanup_pending'; leftovers: LeftoverItem[] };

interface AccountRow {
  id: string;
  address: string;
  state: string;
  hub_address: string | null;
}

interface LeftoverRow {
  resource: CleanupResourceKind;
  detail: string;
}

const notFound = (): AppError => new AppError(ErrorCode.NOT_FOUND, 404);

// Dựng lại tài nguyên từ dòng cleanup_leftover: plain_alias và send_as lưu `<hub>/<địa chỉ>` (DM-20), hai loại còn lại lưu địa chỉ.
const resourceOf = (row: LeftoverRow): CleanupResource => {
  const slash = row.detail.indexOf('/');
  return slash < 0
    ? { resource: row.resource, detail: row.detail, address: row.detail }
    : { resource: row.resource, detail: row.detail, hub: row.detail.slice(0, slash), address: row.detail.slice(slash + 1) };
};

// Xóa alias và login (SPEC-2/R-08, R-09, DSN-1/API-37, RZ-29). Kiểm admin enabled cuối (PLAN-3/TK-20, khóa NOWAIT) chạy trước khi gọi Google và lại trong giao dịch ghi kết quả.
@Injectable()
export class AccountDeleteService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly addressLock: AddressLock,
    private readonly sessions: SessionRepository,
    private readonly lister: ResourceLister,
    private readonly remover: ResourceRemover,
    @Optional() @Inject(STAGED_FILE_CLEANER) private readonly stagedFiles?: StagedFileCleaner,
  ) {}

  async delete(actorId: string, id: string, confirmAddress: string | undefined): Promise<DeleteAccountResult> {
    // SPEC-2/R-08: hộp thoại xác nhận nêu địa chỉ đích; thiếu header là 400 trước mọi tra cứu.
    if (confirmAddress === undefined || confirmAddress.trim() === '') throw new AppError(CONFIRM_ADDRESS_CODE, 400);
    if (!UUID.test(id)) throw notFound();
    // SPEC-2/R-08: không xóa chính mình.
    if (id.toLowerCase() === actorId.toLowerCase()) throw new AppError(CANNOT_DELETE_SELF, 409);
    const target = await this.find(id);
    if (target === undefined) throw notFound();
    // SPEC-2/R-08: địa chỉ xác nhận phải khớp địa chỉ đích (không phân biệt hoa thường, SPEC-1/R-01).
    if (normalizeAddress(confirmAddress) !== target.address) throw new AppError(CONFIRM_ADDRESS_CODE, 400);
    // SPEC-2/R-04, DSN-1/RZ-25: khóa theo địa chỉ, bận thì 409 "đang xử lý" và không chạy gì.
    return this.addressLock.run(target.address, async () => {
      // SPEC-2/R-08, DSN-1/RZ-29: từ chối admin enabled cuối trước khi gỡ bất cứ thứ gì ở Google (khóa nhả ngay, không giữ qua lời gọi Google).
      await withTransaction(this.pool, (tx) => assertAnotherAdminEnabled(tx, id));
      return this.run(id);
    });
  }

  private async run(id: string): Promise<DeleteAccountResult> {
    // Đọc lại trong khóa: một lần xóa khác có thể đã xong khi ta chờ.
    const target = await this.find(id);
    if (target === undefined) throw notFound();
    const flow = GOOGLE_FLOW.hub;

    let leftovers: CleanupLeftover[];
    if (target.state === 'cleanup_pending') {
      // SPEC-2/X-07: lần sau chỉ chạy các dòng cleanup_leftover, không hỏi lại Google về phần khác.
      const { rows } = await this.pool.query<LeftoverRow>('SELECT resource, detail FROM cleanup_leftover WHERE account_id = $1 ORDER BY resource, detail', [id]);
      const listing: CleanupListing = { resources: rows.map(resourceOf), unverified: [] };
      leftovers = await this.remover.removeAll(flow, listing);
    } else {
      // SPEC-2/R-09: hỏi Google cái gì đang tồn tại, không dựa vào bản ghi của app.
      const hubs = (await this.pool.query<{ address: string }>('SELECT address FROM hub ORDER BY address')).rows.map((row) => row.address);
      const listing = await this.lister.list({ flow, address: target.address, hubs, ...(target.hub_address === null ? {} : { aliasHub: target.hub_address }) });
      leftovers = await this.remover.removeAll(flow, listing);
    }

    if (leftovers.length === 0) return this.hardDelete(id);
    return this.markPending(id, leftovers);
  }

  // SPEC-2/R-08, DSN-1/RZ-29: mọi bước đạt thì xóa cứng; các bảng ON DELETE CASCADE đi theo dòng account.
  private hardDelete(id: string): Promise<DeleteAccountResult> {
    return withTransaction(this.pool, async (tx) => {
      // SPEC-2/R-08: kiểm lại dưới khóa, cùng giao dịch với DELETE (một admin khác có thể bị tắt trong lúc dọn Google).
      await assertAnotherAdminEnabled(tx, id);
      await tx.query('DELETE FROM cleanup_leftover WHERE account_id = $1', [id]);
      await tx.query('DELETE FROM slot_reservation WHERE account_id = $1', [id]);
      // CMP-12: trước DELETE, xóa mọi tệp tạm của alias (khóa ngoại RESTRICT).
      await this.stagedFiles?.removeAllForAlias(id, tx);
      await tx.query('DELETE FROM account WHERE id = $1', [id]);
      return { deleted: true };
    });
  }

  // SPEC-2/X-06: một bước lỗi thì login bị chặn (state cleanup_pending), phiên kết thúc, chỗ giữ được nhả (tài nguyên còn sót đã nằm trong tải Google),
  // và phần còn sót được ghi lại. Một giao dịch nên không có lúc tài khoản bị chặn mà phiên còn sống.
  private markPending(id: string, leftovers: CleanupLeftover[]): Promise<DeleteAccountResult> {
    return withTransaction(this.pool, async (tx) => {
      // Admin enabled sang cleanup_pending cũng bớt một admin enabled: cùng kiểm và khóa.
      await assertAnotherAdminEnabled(tx, id);
      await tx.query("UPDATE account SET state = 'cleanup_pending' WHERE id = $1", [id]);
      await this.sessions.revokeAll(id, tx);
      await tx.query('DELETE FROM slot_reservation WHERE account_id = $1', [id]);
      // Chỉ phần còn sót được giữ: bước đã đạt ở lần chạy lại bị bỏ khỏi bảng.
      await tx.query('DELETE FROM cleanup_leftover WHERE account_id = $1', [id]);
      for (const item of leftovers) {
        await tx.query('INSERT INTO cleanup_leftover (account_id, resource, detail, last_error) VALUES ($1, $2, $3, $4)', [id, item.resource, item.detail, item.lastError]);
      }
      return { state: 'cleanup_pending', leftovers: leftovers.map((item) => ({ resource: item.resource, detail: item.detail, last_error: item.lastError })) };
    });
  }

  private async find(id: string): Promise<AccountRow | undefined> {
    const { rows } = await this.pool.query<AccountRow>(
      'SELECT a.id, a.address, a.state, h.address AS hub_address FROM account a LEFT JOIN hub h ON h.id = a.hub_id WHERE a.id = $1',
      [id],
    );
    return rows[0];
  }
}
