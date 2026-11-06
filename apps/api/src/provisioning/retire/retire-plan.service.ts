import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { HUB_ALREADY_DISABLED, HUB_NOT_FOUND } from '../hub-admin.service';
import type { HubLoadReader } from '../hub-load.reader';
import type { HubRepository, HubRow } from '../hub.repository';
import { MOVE_TARGET_CAPACITY_CODE } from '../move/move-plan.service';
import { HUB_UNAVAILABLE_CODE } from '../slot-reservation.service';

// SPEC-2/R-21, DSN-1/API-44: hub còn alias setup incomplete hay clean-up pending thì không retire được (409).
export const RETIRE_PENDING_ALIAS_CODE = 'RETIRE_PENDING_ALIAS';
// SPEC-2/R-21, DSN-1/API-44: tổng chỗ trống của các hub khác không đủ cho mọi alias của hub (409, trước khi ghi gì).
export const RETIRE_CAPACITY_CODE = 'RETIRE_CAPACITY';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PENDING_STATES = ['setup_incomplete', 'cleanup_pending'];

export interface RetirePlan {
  items: { account_id: string; proposed_hub_id: string }[];
  free_total: number;
  ok: boolean;
}

export interface RetireAssignment {
  account_id: string;
  target: HubRow;
}

export interface RetirePlanDeps {
  pool: Pool;
  hubs: Pick<HubRepository, 'listAll' | 'countHeldSlots'>;
  loads: Pick<HubLoadReader, 'read'>;
}

interface Candidate {
  hub: HubRow;
  load: number;
}

// DSN-1/API-44, API-45, RZ-42: chạy thử chỉ đọc và kiểm lệnh retire. Lớp không dùng decorator DI, như MovePlanService: module dựng bằng factory.
export class RetirePlanService {
  constructor(private readonly deps: RetirePlanDeps) {}

  // DSN-1/API-44: đề xuất hub ít tải nhất cho từng alias, không ghi gì.
  async preview(hubId: string): Promise<RetirePlan> {
    const { accounts, candidates, freeTotal } = await this.check(hubId);
    const items = accounts.map((accountId) => {
      // SPEC-2/R-21, DSN-1/RZ-42: hub ít tải nhất còn chỗ; hòa tải thì hub thêm sớm nhất (thứ tự listAll).
      const pick = candidates.filter((c) => c.load < c.hub.capacity).reduce((best, c) => (c.load < best.load ? c : best));
      pick.load += 1;
      return { account_id: accountId, proposed_hub_id: pick.hub.id };
    });
    return { items, free_total: freeTotal, ok: true };
  }

  // DSN-1/API-45: kiểm như chạy thử, rồi kiểm từng hub đích của lệnh (SPEC-2/R-19). Lệnh phải nêu đúng mọi alias của hub.
  async assignments(hubId: string, body: unknown): Promise<{ hub: HubRow; assignments: RetireAssignment[] }> {
    const { hub, accounts, candidates } = await this.check(hubId);
    const requested = parseAssignments(body);
    const expected = new Set(accounts);
    if (requested.length !== expected.size || !requested.every((item) => expected.has(item.account_id))) throw new AppError(ErrorCode.BAD_REQUEST, 400);
    const byId = new Map(candidates.map((c) => [c.hub.id, c]));
    const counts = new Map<string, number>();
    for (const item of requested) {
      // SPEC-2/R-11: hub đích phải enabled, không retiring, khác hub đang retire.
      if (!byId.has(item.target_hub_id)) throw new AppError(HUB_UNAVAILABLE_CODE, 409);
      counts.set(item.target_hub_id, (counts.get(item.target_hub_id) ?? 0) + 1);
    }
    for (const [targetId, count] of counts) {
      // SPEC-2/R-19: thiếu chỗ ở một hub đích thì từ chối toàn bộ trước khi ghi.
      const target = byId.get(targetId)!;
      const free = Math.max(0, target.hub.capacity - target.load);
      if (free < count) throw new AppError(MOVE_TARGET_CAPACITY_CODE, 409, { target_hub_id: targetId, free_on_target: free, requested: count });
    }
    return { hub, assignments: requested.map((item) => ({ account_id: item.account_id, target: byId.get(item.target_hub_id)!.hub })) };
  }

  private async check(hubId: string): Promise<{ hub: HubRow; accounts: string[]; candidates: Candidate[]; freeTotal: number }> {
    if (!UUID.test(hubId)) throw new AppError(HUB_NOT_FOUND, 404);
    const all = await this.deps.hubs.listAll();
    const hub = all.find((row) => row.id === hubId);
    if (hub === undefined) throw new AppError(HUB_NOT_FOUND, 404);
    if (hub.state === 'disabled') throw new AppError(HUB_ALREADY_DISABLED, 409);

    const { rows } = await this.deps.pool.query<{ id: string; state: string }>(
      "SELECT id, state FROM account WHERE hub_id = $1 AND role = 'alias' ORDER BY address",
      [hubId],
    );
    // SPEC-2/R-21, DSN-1/RZ-42: còn alias setup incomplete hay clean-up pending thì từ chối.
    const pending = rows.filter((row) => PENDING_STATES.includes(row.state));
    if (pending.length > 0) throw new AppError(RETIRE_PENDING_ALIAS_CODE, 409, { accounts: pending.map((row) => ({ account_id: row.id, state: row.state })) });

    const candidates: Candidate[] = [];
    for (const row of all) {
      if (row.id === hubId || row.state !== 'enabled' || row.retiring) continue;
      // DSN-1/RZ-25 bước 3: tải Google cộng chỗ giữ.
      const google = await this.deps.loads.read(row.address);
      candidates.push({ hub: row, load: google.count + (await this.deps.hubs.countHeldSlots(row.id, google.addresses)) });
    }
    const freeTotal = candidates.reduce((sum, c) => sum + Math.max(0, c.hub.capacity - c.load), 0);
    // SPEC-2/R-21, X-09: tổng chỗ trống phải đủ cho mọi alias trước khi ghi gì.
    if (freeTotal < rows.length) throw new AppError(RETIRE_CAPACITY_CODE, 409, { free_total: freeTotal, requested: rows.length });
    return { hub, accounts: rows.map((row) => row.id), candidates, freeTotal };
  }
}

function parseAssignments(body: unknown): { account_id: string; target_hub_id: string }[] {
  const list = (body as { assignments?: unknown } | undefined)?.assignments;
  const valid =
    Array.isArray(list) &&
    list.every((item) => typeof item?.account_id === 'string' && UUID.test(item.account_id) && typeof item?.target_hub_id === 'string' && UUID.test(item.target_hub_id)) &&
    new Set(list.map((item) => item.account_id)).size === list.length;
  if (!valid) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return list as { account_id: string; target_hub_id: string }[];
}
