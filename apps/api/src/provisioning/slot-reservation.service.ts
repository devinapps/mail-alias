import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { selectForUpdate, withTransaction, type Tx } from '../db/transaction';
import { processing } from './address-lock';
import { HubLoadReader, type HubLoad } from './hub-load.reader';
import { HubRepository, type HubRow } from './hub.repository';

// Hub không dùng được (không có, disabled hoặc retiring), hub đầy kèm tải/sức chứa, không hub nào còn chỗ khi để hệ thống chọn. Đều 409.
export const HUB_UNAVAILABLE_CODE = 'HUB_UNAVAILABLE';
export const HUB_FULL_CODE = 'HUB_FULL';
export const NO_HUB_CAPACITY_CODE = 'NO_HUB_CAPACITY';

export interface ReserveRequest {
  address: string;
  // null: hệ thống chọn hub ít tải nhất (SPEC-2/R-02).
  hubId: string | null;
  // Tạo account setup_incomplete trong cùng giao dịch với chỗ giữ (DSN-1/RZ-25 bước 3); trả id account.
  createAccount: (tx: Tx, hubId: string) => Promise<string>;
}

export interface Reservation {
  hubId: string;
  accountId: string;
}

// Chỗ giữ đang chạy của account khác: một lần cấp phát hoặc chuyển đang giữ chỗ cuối (SPEC-2/AC-103). `move_source` không thuộc nhóm này.
const RUNNING_KINDS = ['create', 'move_target', 'convert', 'migrate'];

// DSN-1/RZ-25 bước 2 và 3. Người gọi giữ AddressLock của địa chỉ quanh lời gọi (bước 1) và chạy các bước cấp phát sau khi trả về (bước 4).
@Injectable()
export class SlotReservationService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly hubs: HubRepository,
    private readonly loads: HubLoadReader,
  ) {}

  async reserve(request: ReserveRequest): Promise<Reservation> {
    const hub = request.hubId === null ? await this.pickDefaultHub() : await this.requireUsableHub(request.hubId);
    // Bước 2: đọc tải Google trước giao dịch, không gọi Google khi đang giữ khóa dòng hub (RZ-33).
    const google = await this.loads.read(hub.address);
    return withTransaction(this.pool, (tx) => this.reserveUnderLock(tx, hub.id, google, request));
  }

  private async requireUsableHub(hubId: string): Promise<HubRow> {
    const hub = (await this.hubs.listAll()).find((row) => row.id === hubId);
    if (hub === undefined || hub.state !== 'enabled' || hub.retiring) throw new AppError(HUB_UNAVAILABLE_CODE, 409);
    return hub;
  }

  // SPEC-2/R-02, SPEC-2/R-11: ít tải nhất, hòa thì hub thêm sớm nhất (ứng viên đã sắp theo thứ tự thêm). Chỉ chọn để đọc; chỗ trống quyết định dưới khóa.
  private async pickDefaultHub(): Promise<HubRow> {
    let best: { hub: HubRow; load: number } | undefined;
    for (const hub of await this.hubs.listSelectableCandidates()) {
      const google = await this.loads.read(hub.address);
      const load = google.count + (await this.hubs.countHeldSlots(hub.id, google.addresses));
      if (load < hub.capacity && (best === undefined || load < best.load)) best = { hub, load };
    }
    if (best === undefined) throw new AppError(NO_HUB_CAPACITY_CODE, 409);
    return best.hub;
  }

  // Bước 3: giao dịch ngắn chỉ để đếm chỗ. Khóa dòng hub chờ (không NOWAIT) nên hai lần giữ chỗ trên cùng hub xếp hàng và đếm lần lượt.
  private async reserveUnderLock(tx: Tx, hubId: string, google: HubLoad, request: ReserveRequest): Promise<Reservation> {
    const { rows } = await selectForUpdate<HubRow>(tx, 'SELECT id, address, state, retiring, capacity, stored_load, unreachable_since FROM hub WHERE id = $1', [hubId]);
    const hub = rows[0];
    if (hub === undefined || hub.state !== 'enabled' || hub.retiring) throw new AppError(HUB_UNAVAILABLE_CODE, 409);

    // SPEC-2/R-11: chỗ trống = sức chứa - tải Google - chỗ giữ (mọi kind, trừ `move_source` mà địa chỉ còn trong tập tải Google vừa đọc, đã đếm trong tải).
    const { rows: counted } = await tx.query<{ held: number; running: number }>(
      `SELECT COUNT(*) FILTER (WHERE NOT (sr.kind = 'move_source' AND a.address = ANY($2::text[])))::int AS held,
              COUNT(*) FILTER (WHERE sr.kind::text = ANY($3::text[]))::int AS running
       FROM slot_reservation sr JOIN account a ON a.id = sr.account_id
       WHERE sr.hub_id = $1`,
      [hub.id, [...google.addresses], RUNNING_KINDS],
    );
    const load = google.count + counted[0]!.held;
    if (load >= hub.capacity) {
      // SPEC-2/R-04, SPEC-2/AC-103: chỗ cuối đang được một lần cấp phát hoặc chuyển giữ thì "đang xử lý"; không thì hub đầy (SPEC-2/R-11).
      if (counted[0]!.running > 0) throw processing();
      throw new AppError(HUB_FULL_CODE, 409, { load, capacity: hub.capacity });
    }

    const accountId = await request.createAccount(tx, hub.id);
    await tx.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'create')", [hub.id, accountId]);
    return { hubId: hub.id, accountId };
  }
}
