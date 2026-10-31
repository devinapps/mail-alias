import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { GmailApiError, GmailMailClient, type GmailMessage } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { extractAddresses, normalizeAddress } from './address';
import { MailIndexRepository } from './mail-index.repository';
import { type IndexedMessage, StateWriter, initialStates } from './state-writer';

export interface HubRef {
  id: string;
  // Địa chỉ hộp thư hub (dùng làm hộp thư được mạo danh).
  address: string;
}

export interface HistoryResult {
  // historyId cuối của hub, để người gọi lưu làm mốc cho lần sau.
  historyId: string;
  indexed: number;
}

// Bcc không bao giờ được hỏi (DSN-1/RZ-45: Bcc không lưu).
const HEADERS = ['From', 'To', 'Cc', 'Delivered-To'];
const BATCH_SIZE = 100;

// DSN-1/CMP-07, DSN-1/RZ-45, DSN-1/RZ-50: đọc history Gmail của hub, lập chỉ mục metadata và dựng trạng thái đầu cho alias thỏa SPEC-3/R-01.
@Injectable()
export class HistoryProcessor {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(GmailMailClient) private readonly gmail: GmailMailClient,
    @Inject(MailIndexRepository) private readonly repository: MailIndexRepository,
    @Inject(StateWriter) private readonly states: StateWriter,
  ) {}

  // Thư mới (messageAdded) kể từ startHistoryId. Lỗi Gmail (kể cả historyId hết hạn, 404) ném nguyên vẹn để người gọi quyết định.
  async processHistory(hub: HubRef, startHistoryId: string): Promise<HistoryResult> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    const ids = new Set<string>();
    let historyId = startHistoryId;
    let pageToken: string | undefined;
    do {
      const page = await this.gmail.listHistory(ref, {
        startHistoryId,
        historyTypes: ['messageAdded'],
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      for (const record of page.history ?? []) {
        for (const added of record.messagesAdded ?? []) ids.add(added.message.id);
      }
      historyId = page.historyId;
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return { historyId, indexed: await this.indexMessages(hub, [...ids]) };
  }

  // Lập chỉ mục theo id thư (đồng bộ toàn hub dùng lại). Thư đã bị xóa khỏi Gmail (404) bị bỏ qua; số thư đã lập chỉ mục được trả về.
  async indexMessages(hub: HubRef, ids: readonly string[]): Promise<number> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    let indexed = 0;
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
      const items = await this.gmail.batchGetMetadata(ref, ids.slice(start, start + BATCH_SIZE), HEADERS);
      const messages: IndexedMessage[] = [];
      for (const item of items) {
        if ('message' in item) messages.push(toIndexed(item.message));
        else if (!(item.error instanceof GmailApiError && item.error.status === 404)) throw item.error;
      }
      await this.store(hub, messages);
      indexed += messages.length;
    }
    return indexed;
  }

  private async store(hub: HubRef, messages: readonly IndexedMessage[]): Promise<void> {
    if (messages.length === 0) return;
    await withTransaction(this.pool, async (tx) => {
      const aliases = await this.repository.aliasesOfHub(tx, hub.id);
      const owners = await this.repository.ownersOf(tx, hub.id, messages.map((message) => message.id));
      for (const message of messages) {
        await this.repository.upsertMessage(tx, hub.id, message);
        await this.states.writeInitial(tx, message.id, initialStates(message, aliases, owners.get(message.id) ?? new Set()));
      }
    });
  }
}

// SPEC-3/R-02, DSN-1/RZ-46: mọi bản của mỗi header được tách bằng một hàm duy nhất; không so chuỗi trên header thô.
function toIndexed(message: GmailMessage): IndexedMessage {
  const headers = message.payload?.headers ?? [];
  const valuesOf = (name: string): string[] => headers.filter((h) => h.name.trim().toLowerCase() === name).map((h) => h.value);
  const labels = message.labelIds ?? [];
  const internalDate = Number(message.internalDate);
  if (!Number.isSafeInteger(internalDate)) throw new Error(`Gmail message ${message.id} has no valid internalDate`);
  return {
    id: message.id,
    threadId: message.threadId,
    internalDate,
    labels,
    to: extractAddresses(valuesOf('to')),
    cc: extractAddresses(valuesOf('cc')),
    deliveredTo: extractAddresses(valuesOf('delivered-to')),
    // From chỉ lưu khi hub đã gửi thư (SENT); thư đến không bao giờ mang From vào chỉ mục. CHECK của cột đòi địa chỉ đã trim.
    from: labels.includes('SENT') ? firstTrimmed(extractAddresses(valuesOf('from'))) : null,
  };
}

function firstTrimmed(addresses: string[]): string | null {
  const first = addresses[0];
  return first !== undefined && first === normalizeAddress(first) ? first : null;
}
