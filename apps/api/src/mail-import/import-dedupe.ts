import type { Pool } from 'pg';
import type { GmailMailboxRef, GmailMailClient } from '../google/gmail-mail.client';
import type { Sleep } from './backoff';
import { withBackoff } from './backoff';

// Ký tự phá cú pháp q của Gmail: Message-ID mang chúng không tra được ở hub, chỉ còn khóa import_run_item.
const UNSEARCHABLE = /[\s"(){}<>\\\u0000-\u001f\u007f]/;

// SPEC-3/R-27, DSN-1/RZ-71: kiểm trùng chỉ trong thư đã thuộc alias đích, không trong toàn hub:
// khóa import_run_item của các lượt chép thật vào alias đích (Message-ID, hoặc id thư nguồn khi thư không có Message-ID),
// và thư trong hub cùng Message-ID mà alias đích đã có trạng thái (qua R-01 hoặc ImportRun của nó).
export class ImportDedupe {
  private constructor(
    private readonly pool: Pool,
    private readonly mail: Pick<GmailMailClient, 'listMessages'>,
    private readonly hub: GmailMailboxRef,
    private readonly aliasId: string,
    private readonly keys: Set<string>,
    private readonly sleep: Sleep | undefined,
  ) {}

  static async load(pool: Pool, mail: Pick<GmailMailClient, 'listMessages'>, hub: GmailMailboxRef, aliasId: string, sleep?: Sleep): Promise<ImportDedupe> {
    const { rows } = await pool.query<{ message_id: string }>(
      'SELECT i.message_id FROM import_run_item i JOIN import_run r ON r.id = i.run_id WHERE r.target_alias_id = $1 AND r.dry_run = false',
      [aliasId],
    );
    return new ImportDedupe(pool, mail, hub, aliasId, new Set(rows.map((row) => row.message_id)), sleep);
  }

  async has(key: string, hasMessageId: boolean): Promise<boolean> {
    if (this.keys.has(key)) return true;
    if (!hasMessageId) return false;
    const bare = key.trim().replace(/^<(.*)>$/s, '$1');
    if (bare === '' || UNSEARCHABLE.test(bare)) return false;
    const page = await withBackoff(() => this.mail.listMessages(this.hub, { q: `rfc822msgid:${bare}`, includeSpamTrash: true }), { sleep: this.sleep });
    if (page.messages.length === 0) return false;
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = ANY($2) AND view <> 'purged'",
      [this.aliasId, page.messages.map((message) => message.id)],
    );
    return (rowCount ?? 0) > 0;
  }

  add(key: string): void {
    this.keys.add(key);
  }
}
