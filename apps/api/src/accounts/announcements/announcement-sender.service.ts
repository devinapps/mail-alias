import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../../common/config/config.module';
import type { AppConfig } from '../../common/config/config.schema';
import { AppError } from '../../common/errors/error-codes';
import { encodeAddressList, encodeTextHeader } from '../../common/mime/encode-header';
import { createLogger } from '../../common/logging/logger';
import { PG_POOL } from '../../db/db.module';
import { withSessionAdvisoryLock, withTransaction } from '../../db/transaction';
import { GmailMailClient } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { LinkedMailboxChecker } from './linked-mailbox.checker';

// SPEC-2/R-17, DSN-1/RZ-38, DSN-1/API-56 (confirm=true), DSN-1/API-57.
export const ANNOUNCEMENT_IN_PROGRESS = 'ANNOUNCEMENT_IN_PROGRESS';
export const ANNOUNCEMENT_NOT_FOUND = 'ANNOUNCEMENT_NOT_FOUND';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ERROR_TEXT = 500;

interface Recipient {
  id: string;
  address: string;
}

export interface AnnouncementStatus {
  recipient_count: number;
  sent_count: number;
  failures: { account_id: string; address: string; error_text: string }[];
}

// Thư văn bản UTF-8, thân base64. SPEC-4/R-08: header qua mã hóa chung (common/mime): loại ký tự điều khiển, tiêu đề ngoài ASCII thành các encoded-word dưới 75 ký tự và được gấp dòng.
function buildMessage(from: string, to: string, subject: string, body: string): string {
  const wrapped = (Buffer.from(body, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');
  return [
    encodeAddressList('From', [from]),
    encodeAddressList('To', [to]),
    encodeTextHeader('Subject', subject),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapped,
    '',
  ].join('\r\n');
}

@Injectable()
export class AnnouncementSender implements OnApplicationShutdown {
  private readonly logger = createLogger().child({ component: 'announcement-sender' });
  private readonly inflight = new Set<Promise<void>>();
  private readonly concurrency: number;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(CONFIG) config: AppConfig,
    @Inject(LinkedMailboxChecker) private readonly checker: Pick<LinkedMailboxChecker, 'assertSendable'>,
    @Inject(GmailMailClient) private readonly gmail: Pick<GmailMailClient, 'sendMessage'>,
  ) {
    this.concurrency = config.google.announce_concurrency;
  }

  // Đợi các đợt đang gửi nền xong (tắt ứng dụng, test).
  async drain(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.drain();
  }

  // API-56 confirm=true. Trả announcement_id ngay sau INSERT; việc gửi chạy tiếp nền, khóa tư vấn giữ suốt đợt (RZ-38).
  async start(adminId: string, subject: string, body: string, retryOf?: unknown): Promise<string> {
    const admin = await this.pool.query<{ address: string }>('SELECT address FROM account WHERE id = $1', [adminId]);
    // SPEC-2/R-17: hộp thư liên kết kiểm trước khi INSERT announcement và trước khi gửi thư nào; không đạt thì ném 409 nêu lý do và cách sửa.
    const mailbox = await this.checker.assertSendable(admin.rows[0]!.address);
    const original = retryOf === undefined || retryOf === null ? null : await this.originalOf(retryOf);
    let resolveId!: (id: string) => void;
    let rejectId!: (error: unknown) => void;
    const started = new Promise<string>((resolve, reject) => {
      resolveId = resolve;
      rejectId = reject;
    });
    const run = withSessionAdvisoryLock(this.pool, `announce:${adminId}`, async () => {
      const recipients = original === null ? await this.recipients() : await this.failedRecipients(original);
      const created = await this.pool.query<{ id: string }>(
        'INSERT INTO announcement (admin_id, subject, body, recipient_count) VALUES ($1, $2, $3, $4) RETURNING id',
        [adminId, subject, body, recipients.length],
      );
      const id = created.rows[0]!.id;
      resolveId(id);
      await this.deliver(id, original, mailbox, subject, body, recipients);
      await this.summarize(id, mailbox, subject, recipients);
    }).then((result) => {
      if (!result.acquired) rejectId(new AppError(ANNOUNCEMENT_IN_PROGRESS, 409));
    });
    const tracked: Promise<void> = run
      .catch((error: unknown) => {
        rejectId(error);
        this.logger.error({ err: error instanceof Error ? error.name : 'unknown' }, 'Announcement run failed');
      })
      .finally(() => this.inflight.delete(tracked));
    this.inflight.add(tracked);
    return started;
  }

  // API-57.
  async status(id: string): Promise<AnnouncementStatus> {
    if (!UUID.test(id)) throw new AppError(ANNOUNCEMENT_NOT_FOUND, 404);
    const row = await this.pool.query<{ recipient_count: number; sent_count: number }>('SELECT recipient_count, sent_count FROM announcement WHERE id = $1', [id]);
    if (row.rows.length === 0) throw new AppError(ANNOUNCEMENT_NOT_FOUND, 404);
    const failures = await this.pool.query<{ account_id: string; address: string; error_text: string }>(
      'SELECT f.account_id, a.address, f.error_text FROM announcement_failure f JOIN account a ON a.id = f.account_id WHERE f.announcement_id = $1 ORDER BY lower(a.address)',
      [id],
    );
    return { recipient_count: row.rows[0]!.recipient_count, sent_count: row.rows[0]!.sent_count, failures: failures.rows };
  }

  // SPEC-6/R-22: N khi hỏi xác nhận gửi lại = số alias lỗi của đợt gốc còn enabled, cùng tập người nhận mà start() sẽ gửi.
  async retryCount(retryOf: unknown): Promise<number> {
    return (await this.failedRecipients(await this.originalOf(retryOf))).length;
  }

  // DSN-1/RZ-38: người nhận = DISTINCT lower(address) WHERE state = 'enabled' AND role = 'alias'.
  private async recipients(): Promise<Recipient[]> {
    const { rows } = await this.pool.query<Recipient>(
      "SELECT DISTINCT ON (lower(address)) id, address FROM account WHERE state = 'enabled' AND role = 'alias' ORDER BY lower(address), id",
    );
    return rows;
  }

  private async originalOf(retryOf: unknown): Promise<string> {
    if (typeof retryOf !== 'string' || !UUID.test(retryOf)) throw new AppError(ANNOUNCEMENT_NOT_FOUND, 404);
    const { rows } = await this.pool.query('SELECT 1 FROM announcement WHERE id = $1', [retryOf]);
    if (rows.length === 0) throw new AppError(ANNOUNCEMENT_NOT_FOUND, 404);
    return retryOf;
  }

  // retry_of chỉ lấy announcement_failure của đợt gốc; alias không còn enabled thì bỏ qua.
  private async failedRecipients(original: string): Promise<Recipient[]> {
    const { rows } = await this.pool.query<Recipient>(
      "SELECT a.id, a.address FROM announcement_failure f JOIN account a ON a.id = f.account_id WHERE f.announcement_id = $1 AND a.state = 'enabled' AND a.role = 'alias' ORDER BY lower(a.address)",
      [original],
    );
    return rows;
  }

  // Tối đa ANNOUNCE_CONCURRENCY thư cùng lúc; lỗi một người nhận ghi announcement_failure và vòng đi tiếp.
  private async deliver(id: string, original: string | null, mailbox: string, subject: string, body: string, recipients: Recipient[]): Promise<void> {
    const ref = { flow: GOOGLE_FLOW.linked_mailbox, mailbox };
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < recipients.length) {
        const recipient = recipients[next++]!;
        try {
          await this.gmail.sendMessage(ref, buildMessage(mailbox, recipient.address, subject, body));
        } catch (error) {
          const text = (error instanceof Error ? error.message : 'send failed').slice(0, MAX_ERROR_TEXT);
          await this.pool.query('INSERT INTO announcement_failure (announcement_id, account_id, error_text) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, recipient.id, text]);
          continue;
        }
        // Gửi lại thành công thì xóa dòng lỗi của đợt gốc trong cùng giao dịch với việc đếm: bấm gửi lại lần nữa không gửi trùng.
        await withTransaction(this.pool, async (tx) => {
          await tx.query('UPDATE announcement SET sent_count = sent_count + 1 WHERE id = $1', [id]);
          if (original !== null) await tx.query('DELETE FROM announcement_failure WHERE announcement_id = $1 AND account_id = $2', [original, recipient.id]);
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, recipients.length) }, worker));
  }

  // Thư tóm tắt tới hộp thư liên kết; lỗi gửi tóm tắt chỉ ghi log (không có tiêu đề hay địa chỉ trong log).
  private async summarize(id: string, mailbox: string, subject: string, recipients: Recipient[]): Promise<void> {
    const { rows } = await this.pool.query<{ sent_count: number }>('SELECT sent_count FROM announcement WHERE id = $1', [id]);
    const failed = await this.status(id);
    const lines = [`Tổng: ${recipients.length}`, `Đã gửi: ${rows[0]!.sent_count}`, `Lỗi: ${failed.failures.length}`, ...failed.failures.map((f) => `${f.address}: ${f.error_text}`)];
    try {
      await this.gmail.sendMessage({ flow: GOOGLE_FLOW.linked_mailbox, mailbox }, buildMessage(mailbox, mailbox, `Tóm tắt thông báo: ${subject}`, lines.join('\n')));
    } catch {
      this.logger.error('Announcement summary mail failed');
    }
  }
}
