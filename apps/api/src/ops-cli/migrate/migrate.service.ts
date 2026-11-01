import type { Pool } from 'pg';
import { normalizeAddress } from '../../accounts/account.repository';
import { withTransaction } from '../../db/transaction';
import { GOOGLE_FLOW } from '../../google/google-flow';
import type { ReadBackClock } from '../../google/read-back';
import type { AddressLock } from '../../provisioning/address-lock';
import type { ReadyService } from '../../provisioning/ready.service';
import type { SlotReservationService } from '../../provisioning/slot-reservation.service';
import { prepareMigration, type MigrationProblem } from '../migrate-accounts.command';
import type { OldAlias, OldApp, OldLeftover } from './old-app.reader';

export interface MigrateGoogle {
  lock: Pick<AddressLock, 'run'>;
  slots: Pick<SlotReservationService, 'reserveExisting' | 'releaseOnCompletion'>;
  ready: Pick<ReadyService, 'check'>;
  clock: ReadBackClock;
}

export interface PreviewLine {
  kind: 'hub' | 'alias';
  address: string;
  detail: string;
}

export interface ApplyResult {
  hubs: number;
  aliases: number;
  // Alias chưa giữ được chỗ hay chưa qua kiểm ready (chạy lại để thử tiếp).
  failed: string[];
}

// DSN-1/DM-20: group là địa chỉ group (cùng địa chỉ alias); plain_alias và send_as là `<hub>/<alias>`.
const leftoverDetail = (resource: OldLeftover, address: string, hub: string): string => (resource === 'group' ? address : `${hub}/${address}`);

// SPEC-2/R-22, DSN-1/RZ-43. Chỉ chuyển alias: admin do migrate-accounts (SPEC-1/R-20) chuyển; `password_hash` lấy nguyên từ cùng bản ghi.
export class MigrateService {
  constructor(private readonly pool: Pool) {}

  // Lỗi dữ liệu app cũ, cùng bộ kiểm với migrate-accounts trừ `already_exists`: chạy lại là idempotent theo address.
  problems(old: OldApp): MigrationProblem[] {
    const hubs = new Set(old.hubs.map((hub) => normalizeAddress(hub.address)));
    const aliases = old.aliases.filter((item) => item.role === 'alias');
    return prepareMigration(
      aliases.map((item) => ({ address: item.address, displayName: item.displayName, role: 'alias', state: 'enabled', passwordHash: item.passwordHash, mustChangePassword: false, hubAddress: item.hubAddress })),
      hubs,
      new Set(),
    );
  }

  // Chỉ đọc: liệt kê điều --apply sẽ làm, không ghi gì.
  async preview(old: OldApp): Promise<PreviewLine[]> {
    const existing = new Set((await this.pool.query<{ address: string }>('SELECT address FROM account')).rows.map((row) => row.address));
    const known = new Set((await this.pool.query<{ address: string }>('SELECT address FROM hub')).rows.map((row) => row.address));
    const lines: PreviewLine[] = old.hubs.map((hub) => ({ kind: 'hub', address: hub.address, detail: known.has(normalizeAddress(hub.address)) ? 'đã có' : hub.state }));
    for (const item of old.aliases.filter((candidate) => candidate.role === 'alias')) {
      lines.push({ kind: 'alias', address: item.address, detail: existing.has(normalizeAddress(item.address)) ? 'đã có' : `${item.state} -> ${item.hubAddress}` });
    }
    return lines;
  }

  async apply(old: OldApp, google: MigrateGoogle): Promise<ApplyResult> {
    const aliases = old.aliases.filter((item) => item.role === 'alias');
    // Một giao dịch cho phần ghi dữ liệu; ON CONFLICT DO NOTHING theo address nên chạy lại không thêm dòng (idempotent).
    await withTransaction(this.pool, async (tx) => {
      for (const hub of old.hubs) {
        await tx.query('INSERT INTO hub (address, state) VALUES ($1, $2) ON CONFLICT (address) DO NOTHING', [normalizeAddress(hub.address), hub.state]);
      }
      for (const item of aliases) {
        const address = normalizeAddress(item.address);
        const hub = normalizeAddress(item.hubAddress!);
        const pending = item.state === 'cleanup_pending';
        // SPEC-2/R-22, X-18: clean-up pending giữ nguyên trạng thái; còn lại vào setup incomplete, alias disabled mang cờ migrated_disabled (X-17).
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id, migrated_disabled)
           VALUES ($1, $2, 'alias', $3, $4, 1, false, (SELECT id FROM hub WHERE address = $5), $6)
           ON CONFLICT (address) DO NOTHING RETURNING id`,
          [address, item.displayName, pending ? 'cleanup_pending' : 'setup_incomplete', item.passwordHash, hub, item.state === 'disabled'],
        );
        if (rows[0] === undefined || !pending) continue;
        for (const resource of item.leftovers) {
          await tx.query('INSERT INTO cleanup_leftover (account_id, resource, detail) VALUES ($1, $2, $3)', [rows[0].id, resource, leftoverDetail(resource, address, hub)]);
        }
      }
    });
    const failed: string[] = [];
    for (const item of aliases.filter((candidate) => candidate.state !== 'cleanup_pending')) {
      if (!(await this.provision(item, google))) failed.push(item.address);
    }
    return { hubs: old.hubs.length, aliases: aliases.length, failed };
  }

  // Giữ chỗ kind migrate rồi chạy hai thư thử, dưới khóa địa chỉ (RZ-25). Alias đã rời setup incomplete (chạy lại) thì bỏ qua.
  private async provision(item: OldAlias, google: MigrateGoogle): Promise<boolean> {
    const address = normalizeAddress(item.address);
    const hubAddress = normalizeAddress(item.hubAddress!);
    try {
      return await google.lock.run(address, async () => {
        const { rows } = await this.pool.query<{ id: string; state: string; hub_id: string }>('SELECT id, state, hub_id FROM account WHERE address = $1', [address]);
        const row = rows[0];
        if (row === undefined) return false;
        if (row.state !== 'setup_incomplete') return true;
        await google.slots.reserveExisting({ accountId: row.id, address, hubId: row.hub_id, kind: 'migrate' });
        const result = await google.ready.check({ accountId: row.id, flow: GOOGLE_FLOW.hub, address, hubAddress, clock: google.clock });
        // DSN-1/RZ-25 bước 5: ready thì nhả chỗ giữ (tải Google đã gồm alias).
        if (result.ready) await withTransaction(this.pool, (tx) => google.slots.releaseOnCompletion(tx, row.id));
        return result.ready;
      });
    } catch {
      return false;
    }
  }
}
