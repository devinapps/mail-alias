import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { GmailApiError, GmailMailClient, type GmailMessage } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { extractAddresses, normalizeAddress } from './address';
import { MailIndexRepository } from './mail-index.repository';
import { RELAY_HEADERS, sentByHub } from './ownership';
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
const HEADERS = ['From', 'To', 'Cc', 'Delivered-To', ...RELAY_HEADERS];
// DSN-1/RSK-02: Gmail giới hạn tốc độ theo hộp thư; mẻ 100 lời gọi metadata vượt hạn mức và nhận 429. Mẻ nhỏ hơn, và phần tử lỗi tạm
// (429, 5xx) được thử lại có giãn cách (theo Retry-After nếu có), để lần dựng chỉ mục toàn hub không hỏng vì một thư.
const BATCH_SIZE = 25;
const RETRY_LIMIT = 6;
const RETRY_BASE_MS = 1_000;
export const PROCESSOR_SLEEP = Symbol('PROCESSOR_SLEEP');
const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const isTransient = (error: unknown): error is GmailApiError => error instanceof GmailApiError && (error.status === 429 || error.status >= 500);

// DSN-1/CMP-07, DSN-1/RZ-45, DSN-1/RZ-50: đọc history Gmail của hub, lập chỉ mục metadata và dựng trạng thái đầu cho alias thỏa SPEC-3/R-01.
@Injectable()
export class HistoryProcessor {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(GmailMailClient) private readonly gmail: GmailMailClient,
    @Inject(MailIndexRepository) private readonly repository: MailIndexRepository,
    @Inject(StateWriter) private readonly states: StateWriter,
    @Optional() @Inject(PROCESSOR_SLEEP) private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
  ) {}

  // Thư mới (messageAdded) và label SPAM mới gắn (labelAdded) kể từ startHistoryId. Lỗi Gmail (kể cả historyId hết hạn, 404) ném nguyên vẹn để người gọi quyết định.
  async processHistory(hub: HubRef, startHistoryId: string): Promise<HistoryResult> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    const ids = new Set<string>();
    const spammed = new Set<string>();
    // SPEC-3/R-06: nhãn lúc thư tới (record messagesAdded) quyết định spam; nhãn hiện tại của Gmail có thể đã bị Google gắn SPAM sau đó.
    const arrivalSpam = new Map<string, boolean>();
    let historyId = startHistoryId;
    let pageToken: string | undefined;
    do {
      const page = await this.gmail.listHistory(ref, {
        startHistoryId,
        historyTypes: ['messageAdded', 'labelAdded'],
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      for (const record of page.history ?? []) {
        for (const added of record.messagesAdded ?? []) {
          ids.add(added.message.id);
          if (added.message.labelIds !== undefined && !arrivalSpam.has(added.message.id)) arrivalSpam.set(added.message.id, added.message.labelIds.includes('SPAM'));
        }
        for (const change of record.labelsAdded ?? []) if (change.labelIds.includes('SPAM')) spammed.add(change.message.id);
      }
      historyId = page.historyId;
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    // DSN-1/RZ-50: thư đã có trạng thái TRƯỚC lần xử lý này (đọc trước khi ghi trạng thái đầu) mà mang SPAM thì gỡ, kể cả khi nó cũng nằm trong `ids`
    // (hai tiến trình đọc chung một mốc, chạy lại sau lỗi, thư tới trong lúc dựng lại). Thư mới lập chỉ mục trong lần này lấy trạng thái đầu theo label lúc đó.
    const prior = await this.statesOf(hub, [...spammed].filter((id) => ids.has(id)));
    const indexed = await this.indexMessages(hub, [...ids], arrivalSpam);
    // Thư mới tới không SPAM rồi Google gắn SPAM trước khi history được xử lý: vào Inbox theo nhãn lúc tới, SPAM phải gỡ như thư đã có trạng thái.
    await this.removeLateSpam(hub, [...spammed].filter((id) => !ids.has(id) || prior.has(id) || arrivalSpam.get(id) === false));
    return { historyId, indexed };
  }

  // SPEC-3/R-06, DSN-1/RZ-50: Google gắn SPAM sau khi thư đã có trạng thái thì gỡ label SPAM qua client Gmail (CMP-05) để Gmail không tự xóa thư.
  // Trạng thái của mọi alias giữ nguyên, view không đổi. Thư chưa có trạng thái (không thuộc alias nào) giữ nguyên label.
  private async removeLateSpam(hub: HubRef, candidates: readonly string[]): Promise<void> {
    if (candidates.length === 0) return;
    const withState = await this.statesOf(hub, candidates);
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    const removed: string[] = [];
    for (const id of candidates.filter((candidate) => withState.has(candidate))) {
      try {
        await this.gmail.modifyMessage(ref, id, { removeLabelIds: ['SPAM'] });
        removed.push(id);
      } catch (error) {
        // Thư đã bị xóa khỏi Gmail (404) thì không còn gì để gỡ.
        if (!(error instanceof GmailApiError && error.status === 404)) throw error;
      }
    }
    // Làm mới label trong chỉ mục; dòng trạng thái đã có không bị ghi đè khi ghi trạng thái đầu.
    await this.indexMessages(hub, removed);
  }

  private statesOf(hub: HubRef, ids: readonly string[]): Promise<Set<string>> {
    return withTransaction(this.pool, (tx) => this.states.messagesWithState(tx, hub.id, ids));
  }

  // Lập chỉ mục theo id thư (đồng bộ toàn hub dùng lại). Thư đã bị xóa khỏi Gmail (404) bị bỏ qua; số thư đã lập chỉ mục được trả về.
  // `arrivalSpam`: thư nào có SPAM lúc tới (nếu biết); thư không có trong map lấy trạng thái spam theo nhãn hiện tại.
  async indexMessages(hub: HubRef, ids: readonly string[], arrivalSpam: ReadonlyMap<string, boolean> = new Map()): Promise<number> {
    return (await this.fetchAndStore(hub, ids, arrivalSpam)).length;
  }

  // Dựng lại chỉ mục (đồng bộ toàn hub): như indexMessages, rồi thư mang SPAM trong nhãn mới mà đã có trạng thái từ trước lần này thì gỡ SPAM
  // (SPEC-3/R-06, DSN-1/RZ-50). Thư chưa có trạng thái lấy trạng thái đầu theo nhãn hiện tại và giữ nguyên nhãn.
  async reindexMessages(hub: HubRef, ids: readonly string[]): Promise<number> {
    const prior = await this.statesOf(hub, ids);
    const messages = await this.fetchAndStore(hub, ids, new Map());
    await this.removeLateSpam(
      hub,
      messages.filter((message) => message.labels.includes('SPAM') && prior.has(message.id)).map((message) => message.id),
    );
    return messages.length;
  }

  private async fetchAndStore(hub: HubRef, ids: readonly string[], arrivalSpam: ReadonlyMap<string, boolean>): Promise<IndexedMessage[]> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    const indexed: IndexedMessage[] = [];
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
      let pending = ids.slice(start, start + BATCH_SIZE);
      for (let attempt = 0; pending.length > 0; attempt += 1) {
        const items = await this.gmail.batchGetMetadata(ref, pending, HEADERS);
        const messages: IndexedMessage[] = [];
        const retry: string[] = [];
        let lastError: GmailApiError | undefined;
        let waitMs = 0;
        for (const item of items) {
          if ('message' in item) messages.push(toIndexed(item.message));
          else if (item.error instanceof GmailApiError && item.error.status === 404) continue;
          else if (isTransient(item.error)) {
            retry.push(item.id);
            lastError = item.error;
            waitMs = Math.max(waitMs, (item.error.retryAfterSeconds ?? 0) * 1_000);
          } else throw item.error;
        }
        await this.store(hub, messages, arrivalSpam);
        indexed.push(...messages);
        if (retry.length > 0 && attempt + 1 >= RETRY_LIMIT) throw lastError;
        if (retry.length > 0) await this.sleep(Math.max(waitMs, RETRY_BASE_MS * 2 ** attempt));
        pending = retry;
      }
    }
    return indexed;
  }

  private async store(hub: HubRef, messages: readonly IndexedMessage[], arrivalSpam: ReadonlyMap<string, boolean>): Promise<void> {
    if (messages.length === 0) return;
    await withTransaction(this.pool, async (tx) => {
      const aliases = await this.repository.aliasesOfHub(tx, hub.id);
      const owners = await this.repository.ownersOf(tx, hub.id, messages.map((message) => message.id));
      for (const message of messages) {
        await this.repository.upsertMessage(tx, hub.id, message);
        await this.states.writeInitial(tx, message.id, initialStates(message, aliases, owners.get(message.id) ?? new Set(), arrivalSpam.get(message.id)));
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
    // From chỉ lưu khi hub đã gửi thư (sentByHub); thư đến không bao giờ mang From vào chỉ mục. CHECK của cột đòi địa chỉ đã trim.
    from: sentByHub(headers, labels) ? firstTrimmed(extractAddresses(valuesOf('from'))) : null,
  };
}

function firstTrimmed(addresses: string[]): string | null {
  const first = addresses[0];
  return first !== undefined && first === normalizeAddress(first) ? first : null;
}
