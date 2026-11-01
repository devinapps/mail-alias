import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { AppError } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { DirectoryClient, type DirectoryUser } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GoogleNotFoundError } from '../google/google-errors';
import { GoogleAuthService } from '../google/google-auth.service';
import { GOOGLE_FLOW } from '../google/google-flow';
import { ImpersonationGate } from '../google/impersonation-gate';
import { API_NAMES, explainGoogleFailure } from '../health/google-error-explainer';
import { HUB_SCOPES } from '../health/delegation-check.service';
import type { HubRow } from './hub.repository';

export const HUB_NOT_LICENSED_USER = 'HUB_NOT_LICENSED_USER';
export const HUB_ALREADY_EXISTS = 'HUB_ALREADY_EXISTS';
export const HUB_IS_DIRECTORY_ADMIN = 'HUB_IS_DIRECTORY_ADMIN';
export const HUB_IMPERSONATION_FAILED = 'HUB_IMPERSONATION_FAILED';
export const HUB_NOT_FOUND = 'HUB_NOT_FOUND';
export const HUB_ALREADY_DISABLED = 'HUB_ALREADY_DISABLED';
export const HUB_ALREADY_ENABLED = 'HUB_ALREADY_ENABLED';
export const HUB_HAS_ACCOUNTS = 'HUB_HAS_ACCOUNTS';
export const INVALID_CAPACITY = 'INVALID_CAPACITY';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = 'id, address, state, retiring, capacity, stored_load, unreachable_since';

// SPEC-2/R-13: sức chứa mặc định của hub là 30.
const DEFAULT_CAPACITY = 30;

@Injectable()
export class HubAdminService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(CONFIG) private readonly config: AppConfig,
    // Google chưa nối vào ứng dụng (PLAN-3/TK-51) thì thiếu một trong bốn: route trả 501 (cùng cách của DelegationCheckService).
    @Optional() private readonly directory?: DirectoryClient,
    @Optional() private readonly gmail?: GmailMailClient,
    @Optional() private readonly auth?: GoogleAuthService,
    @Optional() private readonly gate?: ImpersonationGate,
  ) {}

  // DSN-1/API-40, DSN-1/RZ-34, SPEC-2/R-13: users.get (có licence, không isAdmin, không phải quản trị viên directory, chưa là hub), rồi xác nhận mạo danh
  // được hộp thư; lỗi ở bất kỳ bước nào thì không INSERT.
  async add(rawAddress: string): Promise<HubRow> {
    const { directory, gmail, auth, gate } = this;
    if (directory === undefined || gmail === undefined || auth === undefined || gate === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    const address = rawAddress.trim().toLowerCase();
    if (address === this.config.google.directory_admin.trim().toLowerCase()) throw new AppError(HUB_IS_DIRECTORY_ADMIN, 409);
    const existing = await this.pool.query('SELECT 1 FROM hub WHERE address = $1', [address]);
    if (existing.rowCount !== 0) throw new AppError(HUB_ALREADY_EXISTS, 409);

    const user = await this.findUser(directory, address);
    // Group, alias và địa chỉ không có trên Google đều không phải user có licence; admin Workspace bị loại như quản trị viên.
    if (user === undefined || user.isMailboxSetup !== true || user.isAdmin === true) throw new AppError(HUB_NOT_LICENSED_USER, 409);

    // Địa chỉ ứng viên nằm trong allowlist của luồng candidate_hub chỉ trong lần này (DSN-1/RZ-36).
    const release = gate.grantCandidateHub(address);
    try {
      const explanation = await this.checkImpersonation(auth, gmail, address);
      if (explanation !== null) throw new AppError(HUB_IMPERSONATION_FAILED, 422, { explanation });
    } finally {
      release();
    }

    try {
      const { rows } = await this.pool.query<HubRow>(
        `INSERT INTO hub (address, state, capacity) VALUES ($1, 'enabled', $2)
         RETURNING id, address, state, retiring, capacity, stored_load, unreachable_since`,
        [address, DEFAULT_CAPACITY],
      );
      return rows[0]!;
    } catch (error) {
      // Hai lần thêm đồng thời: unique của hub.address quyết định.
      if ((error as { code?: string }).code === '23505') throw new AppError(HUB_ALREADY_EXISTS, 409);
      throw error;
    }
  }

  // DSN-1/API-41, DSN-1/RZ-34, SPEC-2/R-13: tắt bị từ chối nếu còn bất kỳ account nào có hub_id này (mọi state). Khóa dòng hub (FOR UPDATE) xung
  // đột với khóa khóa ngoại của INSERT account nên không có account mới lọt vào giữa lúc đếm và lúc đổi state.
  async disable(id: string): Promise<{ state: 'disabled' }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const hub = await this.lock(client, id);
      if (hub.state === 'disabled') throw new AppError(HUB_ALREADY_DISABLED, 409);
      const accounts = await client.query('SELECT 1 FROM account WHERE hub_id = $1 LIMIT 1', [id]);
      if (accounts.rowCount !== 0) throw new AppError(HUB_HAS_ACCOUNTS, 409);
      await client.query("UPDATE hub SET state = 'disabled' WHERE id = $1", [id]);
      await client.query('COMMIT');
      return { state: 'disabled' };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  // DSN-1/API-42, DSN-1/RZ-34, SPEC-2/R-13, R-16: bật lại chỉ khi vẫn mạo danh được hộp thư (cùng kiểm tra của thêm hub); lỗi thì không UPDATE và
  // lời giải thích là của health check.
  async enable(id: string): Promise<{ state: 'enabled' }> {
    const { auth, gmail, gate } = this;
    if (auth === undefined || gmail === undefined || gate === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    const hub = await this.find(id);
    if (hub.state === 'enabled') throw new AppError(HUB_ALREADY_ENABLED, 409);
    const release = gate.grantCandidateHub(hub.address);
    try {
      const explanation = await this.checkImpersonation(auth, gmail, hub.address);
      if (explanation !== null) throw new AppError(HUB_IMPERSONATION_FAILED, 422, { explanation });
    } finally {
      release();
    }
    await this.pool.query("UPDATE hub SET state = 'enabled' WHERE id = $1", [id]);
    return { state: 'enabled' };
  }

  // DSN-1/API-43, SPEC-2/R-13: số nguyên 1..30; nhỏ hơn tải vẫn lưu (hub chỉ ngừng nhận alias mới, không alias nào bị chuyển).
  async setCapacity(id: string, capacity: unknown): Promise<HubRow> {
    if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1 || capacity > 30) throw new AppError(INVALID_CAPACITY, 400);
    await this.find(id);
    const { rows } = await this.pool.query<HubRow>(`UPDATE hub SET capacity = $2 WHERE id = $1 RETURNING ${COLUMNS}`, [id, capacity]);
    return rows[0]!;
  }

  private async find(id: string): Promise<HubRow> {
    const { rows } = await this.pool.query<HubRow>(`SELECT ${COLUMNS} FROM hub WHERE id = $1`, [UUID.test(id) ? id : null]);
    if (rows[0] === undefined) throw new AppError(HUB_NOT_FOUND, 404);
    return rows[0];
  }

  private async lock(client: PoolClient, id: string): Promise<HubRow> {
    const { rows } = await client.query<HubRow>(`SELECT ${COLUMNS} FROM hub WHERE id = $1 FOR UPDATE`, [UUID.test(id) ? id : null]);
    if (rows[0] === undefined) throw new AppError(HUB_NOT_FOUND, 404);
    return rows[0];
  }

  private async findUser(directory: DirectoryClient, address: string): Promise<DirectoryUser | undefined> {
    try {
      return await directory.getUser(GOOGLE_FLOW.candidate_hub, address);
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return undefined;
      throw error;
    }
  }

  // Cùng cách của health check: từng scope một token riêng, rồi một lời gọi Gmail; trả lời giải thích của lỗi đầu tiên, null khi đạt.
  private async checkImpersonation(auth: GoogleAuthService, gmail: GmailMailClient, address: string): Promise<string | null> {
    const failures: { error: unknown; scope: string }[] = [];
    let anyOk = false;
    for (const { scope } of HUB_SCOPES) {
      try {
        await auth.getAccessToken({ flow: GOOGLE_FLOW.candidate_hub, mailbox: address, scope, fresh: true });
        anyOk = true;
      } catch (error) {
        failures.push({ error, scope });
      }
    }
    const first = failures[0];
    if (first !== undefined) return explainGoogleFailure(first.error, { authorizedElsewhere: anyOk, mailbox: address, scope: first.scope }).text;
    try {
      await gmail.listSendAs({ flow: GOOGLE_FLOW.candidate_hub, mailbox: address });
    } catch (error) {
      return explainGoogleFailure(error, { authorizedElsewhere: true, mailbox: address }, API_NAMES.gmail).text;
    }
    return null;
  }
}
