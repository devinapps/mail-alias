import type { Pool } from 'pg';

export type HubUsability = 'usable' | 'no_hub' | 'unreachable';

export interface HubState {
  state: string;
  unreachableSince: Date | null;
}

// DSN-1/RZ-08, SPEC-1/R-08: hub dùng được = account.hub_id có, hub.state = 'enabled' và hub.unreachable_since rỗng (hub đang
// retiring vẫn dùng được). Admin không cần hub. `no_hub` gồm cả hub bị tắt hay bị gỡ (R-08a); `unreachable` là hub mang dấu (R-08b).
export function hubUsability(account: { role: string; hubId: string | null }, hub: HubState | null): HubUsability {
  if (account.role !== 'alias') return 'usable';
  if (account.hubId === null || hub === null || hub.state !== 'enabled') return 'no_hub';
  return hub.unreachableSince === null ? 'usable' : 'unreachable';
}

export async function loadHubUsability(db: Pick<Pool, 'query'>, account: { role: string; hubId: string | null }): Promise<HubUsability> {
  if (account.role !== 'alias' || account.hubId === null) return hubUsability(account, null);
  const { rows } = await db.query<{ state: string; unreachable_since: Date | null }>('SELECT state, unreachable_since FROM hub WHERE id = $1', [
    account.hubId,
  ]);
  return hubUsability(account, rows[0] ? { state: rows[0].state, unreachableSince: rows[0].unreachable_since } : null);
}
