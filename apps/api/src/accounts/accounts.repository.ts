import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import type { AccountListItem, AccountListResponse } from './dto/account-list.dto';

export const ACCOUNT_LIST_PAGE_SIZE = 50;

interface AccountListRow {
  id: string;
  address: string;
  display_name: string;
  role: AccountListItem['role'];
  state: AccountListItem['state'];
  hub_id: string | null;
  hub_address: string | null;
  total: string;
}

// `%` và `_` của người dùng là chữ thường, không phải ký tự đại diện của LIKE.
const likePattern = (filter: string): string => `%${filter.replace(/[\\%_]/g, '\\$&')}%`;

@Injectable()
export class AccountListRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // SPEC-2/R-01, DSN-1/RZ-22: LEFT JOIN hub (alias đã lên admin vẫn có hub_id nên vẫn hiện hub), COUNT(*) OVER() làm total trong cùng truy vấn.
  // Cột liệt kê trắng: không bao giờ SELECT password_hash hay `*`.
  async list(page: number, filter: string | undefined): Promise<AccountListResponse> {
    const { rows } = await this.pool.query<AccountListRow>(
      `SELECT a.id, a.address, a.display_name, a.role, a.state, a.hub_id, h.address AS hub_address, COUNT(*) OVER() AS total
       FROM account a LEFT JOIN hub h ON h.id = a.hub_id
       WHERE $1::text IS NULL OR a.address ILIKE $1 OR a.display_name ILIKE $1
       ORDER BY a.address, a.id
       LIMIT $2 OFFSET $3`,
      [filter === undefined || filter === '' ? null : likePattern(filter), ACCOUNT_LIST_PAGE_SIZE, (page - 1) * ACCOUNT_LIST_PAGE_SIZE],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        address: row.address,
        display_name: row.display_name,
        hub: row.hub_id === null || row.hub_address === null ? null : { id: row.hub_id, address: row.hub_address },
        role: row.role,
        state: row.state,
      })),
      total: rows[0] ? Number(rows[0].total) : 0,
    };
  }
}
