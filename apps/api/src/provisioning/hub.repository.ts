import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

export interface HubRow {
  id: string;
  address: string;
  state: 'enabled' | 'disabled';
  retiring: boolean;
  capacity: number;
  stored_load: number;
  unreachable_since: Date | null;
}

const COLUMNS = 'id, address, state, retiring, capacity, stored_load, unreachable_since';

@Injectable()
export class HubRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // DSN-1/API-38: mọi hub kể cả disabled và retiring, theo thứ tự thêm (created_at, rồi id cho ổn định).
  async listAll(): Promise<HubRow[]> {
    const { rows } = await this.pool.query<HubRow>(`SELECT ${COLUMNS} FROM hub ORDER BY created_at, id`);
    return rows;
  }

  // SPEC-2/R-11, DSN-1/RZ-32: ứng viên của ô chọn, hub enabled và không retiring, theo thứ tự thêm để hòa tải thì hub thêm sớm nhất đứng trước
  // (SPEC-2/R-02). Điều kiện tải nhỏ hơn sức chứa cần tải Google nên do người gọi xét sau khi đọc.
  async listSelectableCandidates(): Promise<HubRow[]> {
    const { rows } = await this.pool.query<HubRow>(`SELECT ${COLUMNS} FROM hub WHERE state = 'enabled' AND NOT retiring ORDER BY created_at, id`);
    return rows;
  }

  // DSN-1/RZ-25 bước 3, DSN-1/DM-18: chỗ giữ của hub, mọi kind đều là chỗ đã dùng, trừ `move_source` mà địa chỉ còn trong tập tải Google vừa đọc
  // (đã đếm trong tải Google, không cộng lần hai). `googleAddresses` là tập lowercase, cùng tài khoản được so theo address (SPEC-1/R-01).
  async countHeldSlots(hubId: string, googleAddresses: ReadonlySet<string>): Promise<number> {
    const { rows } = await this.pool.query<{ held: number }>(
      `SELECT COUNT(*)::int AS held
       FROM slot_reservation sr JOIN account a ON a.id = sr.account_id
       WHERE sr.hub_id = $1 AND NOT (sr.kind = 'move_source' AND a.address = ANY($2::text[]))`,
      [hubId, [...googleAddresses]],
    );
    return rows[0]!.held;
  }
}
