import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AlertSender } from '../alerts/alert-sender';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { HubLoadReader } from './hub-load.reader';
import { HubRepository } from './hub.repository';

export const ALREADY_ACKNOWLEDGED = 'ALREADY_ACKNOWLEDGED';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReconciliationTrigger = 'manual' | 'daily';
export type ReconciliationKind = 'google_only' | 'app_only' | 'stored_load_mismatch';

export interface ReconciliationItem {
  id: string;
  kind: ReconciliationKind;
  address: string | null;
  app_value: string | null;
  google_value: string | null;
  acknowledged_at: Date | null;
}

export interface ReconciliationReport {
  run_id: string | null;
  started_at: Date | null;
  trigger: ReconciliationTrigger | null;
  hubs: { hub_id: string; address: string; items: ReconciliationItem[] }[];
}

interface NewItem {
  hubId: string;
  kind: ReconciliationKind;
  address: string | null;
  appValue: string | null;
  googleValue: string | null;
}

// SPEC-2/R-14, DSN-1/RZ-35: đối soát mỗi hub. Chỉ đọc Google và ghi reconciliation_run/item; không bao giờ ghi lên Google hay đổi account, hub.
@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly hubs: HubRepository,
    private readonly loads: HubLoadReader,
    @Optional() private readonly sender?: AlertSender,
  ) {}

  // Đọc Google của mọi hub trước, rồi ghi lượt và các dòng trong một giao dịch: một hub đọc lỗi thì lỗi đi tiếp và không để lại lượt dở dang.
  async run(trigger: ReconciliationTrigger): Promise<string> {
    const hubs = await this.hubs.listAll();
    const items: NewItem[] = [];
    for (const hub of hubs) {
      const google = await this.loads.read(hub.address);
      // Alias gán trong app theo hub (login admin không có hub nên không vào đây).
      const { rows } = await this.pool.query<{ address: string }>('SELECT address FROM account WHERE hub_id = $1', [hub.id]);
      const app = new Set(rows.map((row) => row.address));
      for (const address of [...google.addresses].sort()) {
        if (!app.has(address)) items.push({ hubId: hub.id, kind: 'google_only', address, appValue: null, googleValue: address });
      }
      for (const address of [...app].sort()) {
        if (!google.addresses.has(address)) items.push({ hubId: hub.id, kind: 'app_only', address, appValue: address, googleValue: null });
      }
      if (hub.stored_load !== google.count) {
        items.push({ hubId: hub.id, kind: 'stored_load_mismatch', address: null, appValue: String(hub.stored_load), googleValue: String(google.count) });
      }
    }
    const client = await this.pool.connect();
    let runId: string;
    try {
      await client.query('BEGIN');
      runId = (await client.query<{ id: string }>('INSERT INTO reconciliation_run (trigger) VALUES ($1) RETURNING id', [trigger])).rows[0]!.id;
      for (const item of items) {
        await client.query('INSERT INTO reconciliation_item (run_id, hub_id, address, kind, app_value, google_value) VALUES ($1, $2, $3, $4, $5, $6)', [
          runId,
          item.hubId,
          item.address,
          item.kind,
          item.appValue,
          item.googleValue,
        ]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    if (items.length > 0) {
      // Cảnh báo chỉ nêu số lượng, không nêu địa chỉ; AlertSender.send không bao giờ ném.
      const hubCount = new Set(items.map((item) => item.hubId)).size;
      await this.sender?.send({
        subject: 'Đối soát hub có chênh lệch',
        text: `Lượt đối soát ${runId} có ${items.length} chênh lệch trên ${hubCount} hub. Xem báo cáo đối soát trong trang quản trị.`,
      });
    }
    return runId;
  }

  // DSN-1/API-59 (xem): lượt mới nhất, mọi hub kể cả hub không có chênh lệch.
  async latest(): Promise<ReconciliationReport> {
    const runs = await this.pool.query<{ id: string; started_at: Date; trigger: ReconciliationTrigger }>('SELECT id, started_at, trigger FROM reconciliation_run ORDER BY started_at DESC, id DESC LIMIT 1');
    const latestRun = runs.rows[0];
    if (latestRun === undefined) return { run_id: null, started_at: null, trigger: null, hubs: [] };
    const hubs = await this.hubs.listAll();
    const { rows } = await this.pool.query<ReconciliationItem & { hub_id: string }>(
      'SELECT id, hub_id, kind, address, app_value, google_value, acknowledged_at FROM reconciliation_item WHERE run_id = $1 ORDER BY kind, address, id',
      [latestRun.id],
    );
    return {
      run_id: latestRun.id,
      started_at: latestRun.started_at,
      trigger: latestRun.trigger,
      hubs: hubs.map((hub) => ({
        hub_id: hub.id,
        address: hub.address,
        items: rows.filter((row) => row.hub_id === hub.id).map(({ hub_id: _hubId, ...item }) => item),
      })),
    };
  }

  // DSN-1/API-59 (acknowledge), SPEC-2/R-14, DSN-1/RZ-35: mọi loại chênh lệch chỉ UPDATE hub.stored_load (về số địa chỉ Google đang chuyển về hub, đọc lúc xác nhận)
  // và đánh dấu đã xem; không bao giờ ghi lên Google hay đổi account, kể cả địa chỉ còn trên hub cũ sau lần chuyển hub.
  async acknowledge(itemId: string, accountId: string): Promise<{ stored_load: number }> {
    if (!UUID.test(itemId)) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const found = await this.pool.query<{ address: string; acknowledged_at: Date | null }>(
      'SELECT h.address, i.acknowledged_at FROM reconciliation_item i JOIN hub h ON h.id = i.hub_id WHERE i.id = $1',
      [itemId],
    );
    const item = found.rows[0];
    if (item === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    if (item.acknowledged_at !== null) throw new AppError(ALREADY_ACKNOWLEDGED, 409);
    // Đọc Google trước giao dịch: đọc lỗi thì không đổi gì.
    const google = await this.loads.read(item.address);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Hai lần xác nhận cùng lúc: chỉ một lần giành được dòng.
      const claimed = await client.query<{ hub_id: string }>(
        'UPDATE reconciliation_item SET acknowledged_at = now(), acknowledged_by = $2 WHERE id = $1 AND acknowledged_at IS NULL RETURNING hub_id',
        [itemId, accountId],
      );
      if (claimed.rows[0] === undefined) throw new AppError(ALREADY_ACKNOWLEDGED, 409);
      await client.query('UPDATE hub SET stored_load = $2 WHERE id = $1', [claimed.rows[0].hub_id, google.count]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return { stored_load: google.count };
  }
}
