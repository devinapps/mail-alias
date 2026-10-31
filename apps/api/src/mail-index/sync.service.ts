import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailApiError, GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { type HubRef, HistoryProcessor } from './history-processor';
import { GMAIL_WATCH_API, type GmailWatchApi } from './watch.service';

// 'initial': hub chưa có mốc, dựng chỉ mục toàn hub. 'incremental': đi tiếp theo history. 'current': push không mới hơn mốc đã lưu.
// 'resync': historyId hết hạn (Gmail trả 404), dựng lại chỉ mục toàn hub.
export type SyncOutcome = 'initial' | 'incremental' | 'current' | 'resync';

const LIST_PAGE_SIZE = 500;

let logger: ReturnType<typeof createLogger> | undefined;
const log = () => (logger ??= createLogger().child({ component: 'mail-sync' }));

// DSN-1/CMP-07, DSN-1/API-81, DSN-1/RSK-02: đồng bộ chỉ mục thư của hub theo historyId. Mốc của từng hub nằm ở mail_sync_cursor (PLAN-4/TK-05).
@Injectable()
export class SyncService {
  // Mỗi hub một hàng đợi: push và job định kỳ không bao giờ chạy chồng nhau trên cùng hub trong tiến trình này.
  private readonly chains = new Map<string, Promise<void>>();
  private readonly pending = new Set<Promise<void>>();

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(GmailMailClient) private readonly gmail: GmailMailClient,
    @Inject(HistoryProcessor) private readonly processor: HistoryProcessor,
    @Inject(GMAIL_WATCH_API) private readonly profile: GmailWatchApi,
  ) {}

  // DSN-1/API-81: nhận push và trả về ngay; history xử lý nền, lỗi chỉ được log (push mất hay lỗi đều được job định kỳ bù, DSN-1/RSK-02).
  // Địa chỉ không thuộc hub đang bật nào thì bỏ qua: thông điệp đúng dạng nhưng không có việc gì để làm.
  handlePush(emailAddress: string, historyId: string): void {
    const work: Promise<void> = this.findEnabledHub(emailAddress)
      .then(async (hub) => {
        if (hub !== undefined) await this.syncHub(hub, historyId);
      })
      .catch((error: unknown) => log().error({ err: error }, 'Không xử lý được history của Gmail push'))
      .finally(() => this.pending.delete(work));
    this.pending.add(work);
  }

  // Chờ mọi việc nền đang chạy (tắt máy êm, test).
  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }

  async enabledHubs(): Promise<HubRef[]> {
    const { rows } = await this.pool.query<HubRef>("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
    return rows;
  }

  // `pushedHistoryId` là historyId trong thông điệp push (không có khi gọi từ job). Lỗi Gmail khác 404 ném nguyên vẹn, mốc không đổi.
  syncHub(hub: HubRef, pushedHistoryId?: string): Promise<SyncOutcome> {
    const run = (this.chains.get(hub.id) ?? Promise.resolve()).then(() => this.sync(hub, pushedHistoryId));
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.chains.set(hub.id, tail);
    void tail.then(() => {
      if (this.chains.get(hub.id) === tail) this.chains.delete(hub.id);
    });
    return run;
  }

  private async sync(hub: HubRef, pushedHistoryId: string | undefined): Promise<SyncOutcome> {
    const cursor = await this.cursorOf(hub.id);
    if (cursor === undefined) {
      await this.rebuild(hub);
      return 'initial';
    }
    // historyId là số nguyên không dấu: so bằng BigInt, không so chuỗi.
    if (pushedHistoryId !== undefined && BigInt(pushedHistoryId) <= BigInt(cursor)) return 'current';
    try {
      const result = await this.processor.processHistory(hub, cursor);
      await this.saveCursor(hub.id, result.historyId, false);
      return 'incremental';
    } catch (error) {
      // DSN-1/RSK-02: Gmail đã bỏ history ở mốc này (404) thì đồng bộ lại toàn hub.
      if (error instanceof GmailApiError && error.status === 404) {
        await this.rebuild(hub);
        return 'resync';
      }
      throw error;
    }
  }

  // DSN-1/RSK-02: lập chỉ mục lại mọi thư của hub (kể cả Spam và Trash) rồi đặt mốc. Mốc lấy TRƯỚC khi liệt kê: thư tới trong lúc
  // liệt kê nằm sau mốc nên lần sau history vẫn thấy chúng. Chỉ upsert chỉ mục và ghi trạng thái đầu cho thư chưa có trạng thái:
  // alias_message_state không bao giờ bị xóa hay ghi đè (trạng thái đọc được giữ, DSN-1/RZ-50). Thư đã có trạng thái mà nay mang SPAM thì gỡ SPAM (SPEC-3/R-06).
  private async rebuild(hub: HubRef): Promise<void> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    const { historyId } = await this.profile.getProfile(ref);
    let pageToken: string | undefined;
    do {
      const page = await this.gmail.listMessages(ref, {
        includeSpamTrash: true,
        maxResults: LIST_PAGE_SIZE,
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      await this.processor.reindexMessages(
        hub,
        page.messages.map((message) => message.id),
      );
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    // Mốc cũ đã bị Gmail bỏ nên mốc mới được đặt dù nhỏ hơn.
    await this.saveCursor(hub.id, historyId, true);
  }

  private async findEnabledHub(emailAddress: string): Promise<HubRef | undefined> {
    const { rows } = await this.pool.query<HubRef>("SELECT id, address FROM hub WHERE address = lower($1) AND state = 'enabled'", [emailAddress]);
    return rows[0];
  }

  // history_id là bigint nhưng pg trả chuỗi.
  private async cursorOf(hubId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ history_id: string }>('SELECT history_id::text AS history_id FROM mail_sync_cursor WHERE hub_id = $1', [hubId]);
    return rows[0]?.history_id;
  }

  // Mốc chỉ tiến lên trừ khi `force`; watch_expires_at không bị đụng tới.
  private async saveCursor(hubId: string, historyId: string, force: boolean): Promise<void> {
    await this.pool.query(
      `INSERT INTO mail_sync_cursor (hub_id, history_id, updated_at) VALUES ($1, $2::bigint, now())
       ON CONFLICT (hub_id) DO UPDATE SET history_id = EXCLUDED.history_id, updated_at = EXCLUDED.updated_at
       ${force ? '' : 'WHERE mail_sync_cursor.history_id < EXCLUDED.history_id'}`,
      [hubId, historyId],
    );
  }
}
