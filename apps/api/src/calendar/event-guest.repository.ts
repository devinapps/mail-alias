import type { Pool } from 'pg';

// DSN-2/DM-08: danh sách khách app tự giữ, theo iCalUID (cả chuỗi lặp), địa chỉ lưu dạng lower().
export class EventGuestRepository {
  constructor(private readonly pool: Pool) {}

  async add(accountId: string, icalUid: string, addresses: string[]): Promise<void> {
    if (addresses.length === 0) return;
    await this.pool.query('INSERT INTO event_guest (account_id, ical_uid, address) SELECT $1, $2, lower(unnest($3::text[])) ON CONFLICT DO NOTHING', [
      accountId,
      icalUid,
      addresses,
    ]);
  }
}
