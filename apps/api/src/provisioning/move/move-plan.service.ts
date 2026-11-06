import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import type { HubLoadReader } from '../hub-load.reader';
import type { HubRepository, HubRow } from '../hub.repository';
import { HUB_UNAVAILABLE_CODE } from '../slot-reservation.service';

// SPEC-2/R-19: tổng chỗ trống của hub đích không đủ cho mọi alias của lệnh (409, trước khi ghi gì).
export const MOVE_TARGET_CAPACITY_CODE = 'MOVE_TARGET_CAPACITY';
// SPEC-2/R-19, SPEC-2/AC-96: alias ở clean-up pending (hay setup incomplete) không chuyển được.
export const MOVE_ACCOUNT_NOT_MOVABLE_CODE = 'MOVE_ACCOUNT_NOT_MOVABLE';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_MOVABLE_STATES = ['cleanup_pending', 'setup_incomplete'];

export interface MoveRequest {
  account_ids: string[];
  target_hub_id: string;
}

export interface MovePlanItem {
  account_id: string;
  address: string;
  from_hub_id: string;
  // already_done: alias đã ở hub đích (chạy lại lệnh đã xong, SPEC-2/R-21).
  action: 'move' | 'already_done';
}

export interface MovePlan {
  items: MovePlanItem[];
  free_on_target: number;
  ok: boolean;
}

export interface MovePlanDeps {
  pool: Pool;
  hubs: Pick<HubRepository, 'listAll' | 'countHeldSlots'>;
  loads: Pick<HubLoadReader, 'read'>;
}

interface AccountRow {
  id: string;
  address: string;
  role: string;
  state: string;
  hub_id: string | null;
}

// DSN-1/API-46, DSN-1/RZ-42: chạy thử chỉ đọc. Lớp không dùng decorator DI, như AliasResendService: module dựng bằng factory.
export class MovePlanService {
  constructor(private readonly deps: MovePlanDeps) {}

  // Kiểm đầu vào; không có gì để ghi. Thiếu chỗ thì 409 SPEC-2/R-19 nêu số chỗ trống và số alias cần chuyển.
  async preview(body: unknown): Promise<{ plan: MovePlan; target: HubRow }> {
    const request = parseRequest(body);
    const target = (await this.deps.hubs.listAll()).find((hub) => hub.id === request.target_hub_id);
    if (target === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    // SPEC-2/R-11: hub disabled hay retiring không nhận alias mới.
    if (target.state !== 'enabled' || target.retiring) throw new AppError(HUB_UNAVAILABLE_CODE, 409);

    const { rows } = await this.deps.pool.query<AccountRow>('SELECT id, address, role, state, hub_id FROM account WHERE id = ANY($1::uuid[])', [request.account_ids]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const items: MovePlanItem[] = [];
    for (const id of request.account_ids) {
      const account = byId.get(id);
      // SPEC-2/R-08, SPEC-2/AC-37: tài khoản đã xóa (hay login admin, không có hub) là not found.
      if (account === undefined || account.role !== 'alias' || account.hub_id === null) throw new AppError(ErrorCode.NOT_FOUND, 404);
      if (NOT_MOVABLE_STATES.includes(account.state)) throw new AppError(MOVE_ACCOUNT_NOT_MOVABLE_CODE, 409, { account_id: id, state: account.state });
      items.push({ account_id: id, address: account.address, from_hub_id: account.hub_id, action: account.hub_id === target.id ? 'already_done' : 'move' });
    }

    // SPEC-2/R-19, DSN-1/RZ-40: tổng chỗ trống của hub đích (tải Google + chỗ giữ, RZ-25 bước 3) cho mọi alias cần chuyển, trước khi ghi gì.
    const google = await this.deps.loads.read(target.address);
    const free = Math.max(0, target.capacity - google.count - (await this.deps.hubs.countHeldSlots(target.id, google.addresses)));
    const requested = items.filter((item) => item.action === 'move').length;
    if (free < requested) throw new AppError(MOVE_TARGET_CAPACITY_CODE, 409, { free_on_target: free, requested });
    return { plan: { items, free_on_target: free, ok: true }, target };
  }
}

function parseRequest(body: unknown): MoveRequest {
  const value = body as Partial<MoveRequest> | undefined;
  const ids = value?.account_ids;
  const target = value?.target_hub_id;
  const valid =
    Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && UUID.test(id)) && new Set(ids).size === ids.length && typeof target === 'string' && UUID.test(target);
  if (!valid) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return { account_ids: ids as string[], target_hub_id: target as string };
}
