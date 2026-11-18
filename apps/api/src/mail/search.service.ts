import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { requireAliasAddress } from './mail-alias';
import { ID_FORMAT } from './mail-ownership.lookup';
import { escapeSearchTerm, searchWords } from './query-escape';
import { decodeSnippet } from './snippet-text';

const logger = createLogger().child({ component: 'mail' });

// SPEC-3/R-25: mỗi trang 20 thư.
export const SEARCH_PAGE_SIZE = 20;
// Gmail messages.list trả tối đa 500 id mỗi trang; đọc tối đa 10 trang (5000 thư khớp) cho mỗi lần tìm để một chuỗi quá rộng không quét cả hộp thư hub.
const GMAIL_LIST_PAGE = 500;
const MAX_LIST_PAGES = 10;
const MAX_ID_LENGTH = 128;
const METADATA_HEADERS = ['Subject', 'From'] as const;
// Gmail chỉ khớp theo từ nguyên ("999" không tìm ra "999999"). Nên ngoài kết quả của Gmail, tìm thêm chuỗi con trong tiêu đề, người gửi, người nhận và đoạn
// trích của SCAN_LIMIT thư mới nhất của alias (báo cáo kiểm thử 2026-11-09). Từ khóa ngắn hơn SCAN_MIN_LENGTH ký tự không quét.
const SCAN_LIMIT = 300;
const SCAN_MIN_LENGTH = 2;
const SCAN_HEADERS = ['Subject', 'From', 'To', 'Cc'] as const;

// Một kết quả là một thư (không phải hội thoại); mở trong màn hình hội thoại bằng threadId.
export interface SearchResult {
  id: string;
  threadId: string;
  internalDate: number;
  subject: string;
  snippet: string;
  from: string;
}

export interface SearchPage {
  results: SearchResult[];
  nextCursor: string | null;
}

interface Keyset {
  internalDate: number;
  id: string;
}

interface OwnedMessage extends Keyset {
  threadId: string;
}

const badCursor = (): AppError => new AppError(ErrorCode.BAD_REQUEST, 400);
const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);

// Cursor mờ với trình duyệt (SPEC-3/R-03): base64url của vị trí thư cuối đã hiện. Không mang chuỗi tìm: chuỗi do trình duyệt gửi lại mỗi trang.
const encodeCursor = ({ internalDate, id }: Keyset): string => Buffer.from(JSON.stringify({ d: internalDate, i: id })).toString('base64url');

function decodeCursor(cursor: string): Keyset {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw badCursor();
  }
  const { d, i } = (typeof value === 'object' && value !== null ? value : {}) as { d?: unknown; i?: unknown };
  if (typeof d !== 'number' || !Number.isSafeInteger(d) || typeof i !== 'string' || i.length > MAX_ID_LENGTH || !ID_FORMAT.test(i)) throw badCursor();
  return { internalDate: d, id: i };
}

type Headers = Array<{ name: string; value: string }>;
const header = (headers: Headers | undefined, name: string): string => headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value ?? '';

// DSN-1/API-80, RZ-69, CMP-06.
@Injectable()
export class SearchService {
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  async search(session: Session, q: string, cursor?: string): Promise<SearchPage> {
    // SPEC-3/R-03: địa chỉ alias đọc từ tài khoản của phiên, rỗng thì lỗi trước khi chạm Google.
    const account = await this.accounts.findById(session.accountId);
    requireAliasAddress(account?.address);
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    // SPEC-3/R-25: chuỗi rỗng không có gì để tìm: không gọi Google, không trả thư nào (SPEC-3/AC-80).
    const term = escapeSearchTerm(q);
    if (term === '') return { results: [], nextCursor: null };
    if (!this.client) throw unavailable();

    const hub = await this.hubAddress(session.accountId);
    const candidates = await this.matchingIds(hub, term);
    const known = new Set(candidates);
    for (const id of await this.substringIds(hub, session.accountId, searchWords(q), known)) known.add(id);
    candidates.splice(0, candidates.length, ...known);
    const rows = await this.ownedPage(session.accountId, candidates, after);
    const page = rows.slice(0, SEARCH_PAGE_SIZE);
    const last = page.at(-1);
    return {
      results: await this.describe(hub, page),
      nextCursor: rows.length > SEARCH_PAGE_SIZE && last ? encodeCursor(last) : null,
    };
  }

  private async hubAddress(aliasId: string): Promise<string> {
    const { rows } = await this.pool.query<{ address: string }>('SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [aliasId]);
    if (!rows[0]) throw new AppError(ErrorCode.INTERNAL_ERROR, 500);
    return rows[0].address;
  }

  // Id thư của cả hộp thư hub khớp từ khóa (SPEC-3/R-25): Gmail không biết alias nên đây chỉ là ứng viên; Spam và Trash không được tìm (includeSpamTrash tắt).
  private async matchingIds(hub: string, term: string): Promise<string[]> {
    const ids = new Set<string>();
    try {
      let pageToken: string | undefined;
      for (let pages = 0; pages < MAX_LIST_PAGES; pages += 1) {
        const page = await this.client!.listMessages({ flow: GOOGLE_FLOW.hub, mailbox: hub }, { q: term, maxResults: GMAIL_LIST_PAGE, ...(pageToken === undefined ? {} : { pageToken }) });
        for (const { id } of page.messages) ids.add(id);
        if (page.nextPageToken === undefined) break;
        pageToken = page.nextPageToken;
      }
    } catch (error) {
      logger.warn({ err: error }, 'Tìm thư: lệnh list của Gmail thất bại');
      throw unavailable();
    }
    return [...ids];
  }

  // Thư mới nhất của alias (active hoặc imported) mà tiêu đề, người gửi, người nhận hoặc đoạn trích chứa chuỗi con (không phân biệt hoa thường).
  // Thư Gmail đã tìm ra (`known`) không cần đọc lại. Quyền sở hữu vẫn do ownedPage lọc sau cùng.
  private async substringIds(hub: string, aliasId: string, words: string, known: ReadonlySet<string>): Promise<string[]> {
    if (words.length < SCAN_MIN_LENGTH) return [];
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT m.id
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND s.view IN ('active', 'imported')
        ORDER BY m.internal_date DESC, m.id
        LIMIT $2`,
      [aliasId, SCAN_LIMIT],
    );
    const ids = rows.map((row) => row.id).filter((id) => !known.has(id));
    if (ids.length === 0) return [];
    let items;
    try {
      items = await this.client!.batchGetMetadata({ flow: GOOGLE_FLOW.hub, mailbox: hub }, ids, SCAN_HEADERS);
    } catch (error) {
      logger.warn({ err: error }, 'Tìm thư: quét chuỗi con thất bại, chỉ dùng kết quả của Gmail');
      return [];
    }
    const needle = words.toLowerCase();
    const found: string[] = [];
    for (const item of items) {
      if ('error' in item) continue;
      const headers = item.message.payload?.headers;
      const text = [...SCAN_HEADERS.map((name) => header(headers, name)), decodeSnippet(item.message.snippet)].join('\n').toLowerCase();
      if (text.includes(needle)) found.push(item.id);
    }
    return found;
  }

  // SPEC-3/R-25, DSN-1/RZ-69: lọc lại qua alias_message_state của alias, chỉ view active hoặc imported, mới nhất trước theo internalDate rồi id, keyset;
  // lấy dư một thư để biết còn trang sau.
  private async ownedPage(aliasId: string, ids: string[], after: Keyset | undefined): Promise<OwnedMessage[]> {
    if (ids.length === 0) return [];
    const params: unknown[] = [aliasId, ids];
    let seek = '';
    if (after) {
      params.push(after.internalDate, after.id);
      seek = 'AND (m.internal_date < $3 OR (m.internal_date = $3 AND m.id > $4))';
    }
    params.push(SEARCH_PAGE_SIZE + 1);
    const { rows } = await this.pool.query<{ id: string; thread_id: string; internal_date: string }>(
      `SELECT m.id, m.thread_id, m.internal_date
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND s.view IN ('active', 'imported') AND m.id = ANY($2::text[]) ${seek}
        ORDER BY m.internal_date DESC, m.id
        LIMIT $${params.length}`,
      params,
    );
    return rows.map((row) => ({ id: row.id, threadId: row.thread_id, internalDate: Number(row.internal_date) }));
  }

  // Tiêu đề, snippet, người gửi: một lệnh batch cho các thư của trang. Thư chỉ mục còn mà Gmail đã xóa (404) bị bỏ qua; lỗi khác là 503 (SPEC-3/R-09).
  private async describe(hub: string, page: OwnedMessage[]): Promise<SearchResult[]> {
    if (page.length === 0) return [];
    let items;
    try {
      items = await this.client!.batchGetMetadata({ flow: GOOGLE_FLOW.hub, mailbox: hub }, page.map((row) => row.id), METADATA_HEADERS);
    } catch (error) {
      logger.warn({ err: error }, 'Tìm thư: lệnh batch metadata thất bại');
      throw unavailable();
    }
    const byId = new Map<string, { snippet: string; headers: Headers | undefined }>();
    for (const item of items) {
      if (!('error' in item)) byId.set(item.id, { snippet: decodeSnippet(item.message.snippet), headers: item.message.payload?.headers });
      else if (item.error.status !== 404) throw unavailable();
    }
    return page.flatMap((row) => {
      const message = byId.get(row.id);
      return message ? [{ ...row, subject: header(message.headers, 'Subject'), snippet: message.snippet, from: header(message.headers, 'From') }] : [];
    });
  }
}
