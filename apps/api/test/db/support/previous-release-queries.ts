import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { AccountRepository } from '../../../src/accounts/account.repository';
import { PasswordHasher } from '../../../src/auth/password-hasher';
import { SessionRepository } from '../../../src/auth/session.repository';
import { ThreadListRepository } from '../../../src/mail/thread-list.repository';
import { seedAccount, seedHub } from '../../support/accounts';

// SPEC-4/R-03, DSN-1/RZ-79: "bản trước" là mã ứng dụng hiện tại; bộ truy vấn của nó cho đăng nhập (tìm tài khoản, xác minh
// mật khẩu, mở và đọc phiên) và danh sách Inbox gọi đúng các repository thật, nên mỗi lệnh SQL bản trước chạy đều được kiểm.

export interface PreviousReleaseData {
  hubId: string;
  aliasId: string;
  address: string;
  password: string;
  threadId: string;
  messageId: string;
}

// Dữ liệu bản trước đã ghi: một hub, một alias, một thư đến trong Inbox của alias.
export async function seedPreviousReleaseData(pool: Pool): Promise<PreviousReleaseData> {
  const hubId = await seedHub(pool);
  const { account, password } = await seedAccount(pool, { hubId });
  const threadId = 'a1b2c3d4e5f60708';
  const messageId = 'f1e2d3c4b5a60708';
  await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hubId, messageId, threadId, 1_760_000_000_000]);
  await pool.query(
    `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
     VALUES ($1, $2, false, false, 'active', now())`,
    [account.id, messageId],
  );
  return { hubId, aliasId: account.id, address: account.address, password, threadId, messageId };
}

export interface PreviousReleaseResult {
  loginAccountId: string;
  sessionAccountId: string;
  inboxThreadIds: string[];
}

// Chạy bộ truy vấn của bản trước; ném lỗi nếu một lệnh SQL lỗi hay đăng nhập không thành.
export async function runPreviousReleaseQueries(pool: Pool, data: PreviousReleaseData): Promise<PreviousReleaseResult> {
  const credentials = await new AccountRepository(pool).findCredentialsByAddress(data.address);
  if (!credentials || !(await new PasswordHasher().verify(credentials.passwordHash, data.password))) {
    throw new Error('bản trước không đăng nhập được');
  }
  const sessions = new SessionRepository(pool);
  const tokenHash = randomBytes(32);
  const now = new Date();
  await sessions.insert(tokenHash, credentials.account.id, now, new Date(now.getTime() + 3_600_000));
  const live = await sessions.findLive(tokenHash, now);
  if (!live) throw new Error('bản trước không đọc được phiên vừa mở');
  const inbox = await new ThreadListRepository(pool).page(live.accountId, 'inbox');
  return {
    loginAccountId: credentials.account.id,
    sessionAccountId: live.accountId,
    inboxThreadIds: inbox.threads.map((thread) => thread.threadId),
  };
}
