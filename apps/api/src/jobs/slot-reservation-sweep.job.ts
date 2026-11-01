import type { Pool } from 'pg';
import type { Logger } from 'pino';
import type { AlertContent } from '../alerts/alert-sender';
import { withSessionAdvisoryLock } from '../db/transaction';
import type { JobContext, JobDefinition } from './job-registry';

export interface SweptSlot {
  accountId: string;
  hubId: string;
  kind: string;
}

// Giá trị theo DSN-1/RZ-25 bước 5 (c): dòng giữ chỗ quá 30 phút, quét mỗi 10 phút.
const ORPHAN_AFTER_MINUTES = 30;

// DSN-1/RZ-25 bước 5 (c), CMP-13: quét chỗ giữ mồ côi (tiến trình chuyển hay cấp phát bị giết giữa chừng). Chỉ xóa dòng mà account không ở
// setup_incomplete hay cleanup_pending và không tiến trình nào còn giữ khóa địa chỉ (cùng khóa `addr:` của AddressLock, nhả ngay).
// Mỗi dòng bị quét ghi log và báo CMP-10, vì lần chuyển dở dang có thể để lại chênh lệch mà đối soát (RZ-35) sẽ thấy.
export class SlotReservationSweepJob implements JobDefinition {
  readonly name = 'slot-reservation-sweep';
  readonly schedule = '*/10 * * * *';
  // Lượt lỡ không cần bù: lượt sau (10 phút) quét cùng điều kiện.
  readonly catchUp = false;

  constructor(
    private readonly pool: Pool,
    private readonly logger: Logger,
    // Thiếu thì chỉ ghi log (cùng cách AlertIncidentService khi chưa cấu hình bộ gửi).
    private readonly sender?: { send(content: AlertContent): Promise<boolean> },
  ) {}

  async run(_context: JobContext): Promise<void> {
    await this.sweep();
  }

  async sweep(): Promise<SweptSlot[]> {
    const { rows: candidates } = await this.pool.query<{ account_id: string; hub_id: string; kind: string; address: string }>(
      `SELECT sr.account_id, sr.hub_id, sr.kind::text AS kind, a.address
       FROM slot_reservation sr JOIN account a ON a.id = sr.account_id
       WHERE sr.created_at < now() - make_interval(mins => $1) AND a.state NOT IN ('setup_incomplete', 'cleanup_pending')
       ORDER BY sr.created_at`,
      [ORPHAN_AFTER_MINUTES],
    );
    const swept: SweptSlot[] = [];
    for (const candidate of candidates) {
      const result = await withSessionAdvisoryLock(this.pool, `addr:${candidate.address.trim().toLowerCase()}`, async () => {
        // Kiểm lại điều kiện dưới khóa: dòng có thể đã được nhả hoặc account đổi trạng thái từ lúc chọn.
        const { rowCount } = await this.pool.query(
          `DELETE FROM slot_reservation sr USING account a
           WHERE sr.account_id = $1 AND sr.kind = $2::slot_reservation_kind AND a.id = sr.account_id
             AND sr.created_at < now() - make_interval(mins => $3) AND a.state NOT IN ('setup_incomplete', 'cleanup_pending')`,
          [candidate.account_id, candidate.kind, ORPHAN_AFTER_MINUTES],
        );
        return (rowCount ?? 0) > 0;
      });
      if (!result.acquired || !result.value) continue;
      const slot: SweptSlot = { accountId: candidate.account_id, hubId: candidate.hub_id, kind: candidate.kind };
      swept.push(slot);
      this.logger.warn({ event: 'slot_reservation_swept', ...slot }, 'Đã quét chỗ giữ mồ côi');
      await this.sender?.send({
        subject: `Đã quét chỗ giữ mồ côi của ${candidate.address} (${candidate.kind})`,
        text: `Chỗ giữ kind ${candidate.kind} của ${candidate.address} trên hub ${candidate.hub_id} quá ${ORPHAN_AFTER_MINUTES} phút không có tiến trình xử lý nên đã bị xóa. Lần chuyển dở dang có thể để lại chênh lệch; kiểm báo cáo đối soát.`,
      });
    }
    return swept;
  }
}
