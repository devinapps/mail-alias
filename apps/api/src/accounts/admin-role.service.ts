import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service';
import { normalizeIp } from '../auth/client-ip';
import { SessionService } from '../auth/session.service';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { type Tx, withTransaction } from '../db/transaction';
import { AccountRepository, type AccountRole } from './account.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Tên loại sự kiện audit của việc đổi vai trò (SPEC-1/R-19): do người làm đặt.
export const ROLE_AUDIT = { action: 'role_change', granted: 'granted', revoked: 'revoked' } as const;

const notFound = (): AppError => new AppError(ErrorCode.NOT_FOUND, 404);
const forbidden = (): AppError => new AppError(ErrorCode.FORBIDDEN, 403);
const conflict = (code: string, details?: Record<string, boolean>): AppError => new AppError(code, 409, details);

interface Row {
  id: string;
  address: string;
  role: AccountRole;
  hub_id: string | null;
}

@Injectable()
export class AdminRoleService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly accounts: AccountRepository,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  // DSN-1/API-09, RZ-17: cấp. Thứ tự của bảng quyết định SPEC-1/R-17: không tồn tại 404, chính mình 403, không đổi gì 200, alias đang dùng chưa xác nhận 409.
  grant(actorId: string, targetId: string, confirmed: boolean | undefined, sourceIp: string | null): Promise<{ changed: boolean }> {
    return this.change('admin', actorId, targetId, confirmed === true, sourceIp);
  }

  // DSN-1/API-10, RZ-17: thu hồi; thêm hai từ chối 409: admin cuối cùng, login chỉ admin (không hub).
  revoke(actorId: string, targetId: string, sourceIp: string | null): Promise<{ changed: boolean }> {
    return this.change('alias', actorId, targetId, false, sourceIp);
  }

  private async change(to: AccountRole, actorId: string, targetId: string, confirmed: boolean, sourceIp: string | null): Promise<{ changed: boolean }> {
    if (!UUID.test(targetId)) throw notFound();
    const source = normalizeIp(sourceIp);
    return withTransaction(this.pool, async (tx) => {
      // Khóa theo một thứ tự cố định để không deadlock: với thu hồi, mọi dòng admin theo id (hai admin thu hồi chéo cùng lúc được tuần tự hóa
      // và người đến sau thấy vai trò đã đổi), rồi dòng đích nếu đích không phải admin; với cấp, chỉ dòng đích.
      const admins = to === 'alias' ? await this.lockAdmins(tx) : [];
      const target = admins.find((row) => row.id === targetId) ?? (await this.lockRow(tx, targetId));
      if (target === null) throw notFound();
      // Người gọi phải còn là admin lúc giữ khóa (có thể vừa bị thu hồi bởi request song song).
      const actor = admins.find((row) => row.id === actorId) ?? (await this.rowOf(tx, actorId));
      if (actor === null || actor.role !== 'admin') throw forbidden();
      if (target.id === actorId) throw forbidden();

      if (to === 'alias') {
        // Chỉ đạt tới được khi người gọi vẫn nằm trong `admins` (đã qua kiểm 403 ở trên), nên với đích là admin khác thì luôn có từ hai admin; giữ theo RZ-17 làm lưới an toàn.
        if (target.role === 'admin' && admins.length === 1) throw conflict('LAST_ADMIN');
        if (target.role === 'admin' && target.hub_id === null) throw conflict('ADMIN_ONLY_LOGIN');
      }
      if (target.role === to) return { changed: false };
      if (to === 'admin' && target.hub_id !== null && !confirmed) throw conflict('CONFIRMATION_REQUIRED', { confirmationRequired: true });

      // SPEC-1/R-10, R-18: chỉ đổi role, rồi kết thúc mọi phiên của đích, một bản ghi audit, cùng giao dịch.
      await this.accounts.setRole(tx, target.id, to);
      await this.sessions.revokeAll(target.id, tx);
      await this.audit.append(
        { actor: actor.address, target: target.address, sourceIp: source, action: ROLE_AUDIT.action, result: to === 'admin' ? ROLE_AUDIT.granted : ROLE_AUDIT.revoked },
        tx,
      );
      return { changed: true };
    });
  }

  private async lockAdmins(tx: Tx): Promise<Row[]> {
    const { rows } = await tx.query<Row>("SELECT id, address, role, hub_id FROM account WHERE role = 'admin' ORDER BY id FOR UPDATE");
    return rows;
  }

  private async lockRow(tx: Tx, id: string): Promise<Row | null> {
    const { rows } = await tx.query<Row>('SELECT id, address, role, hub_id FROM account WHERE id = $1 FOR UPDATE', [id]);
    return rows[0] ?? null;
  }

  private async rowOf(tx: Tx, id: string): Promise<Row | null> {
    const { rows } = await tx.query<Row>('SELECT id, address, role, hub_id FROM account WHERE id = $1', [id]);
    return rows[0] ?? null;
  }
}
