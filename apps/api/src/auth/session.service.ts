import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../db/transaction';
import { sessionCookie } from '../common/session-cookie';
import { type LiveSession, SessionRepository } from './session.repository';

export interface SessionClock {
  now(): Date;
}
export const SESSION_CLOCK = Symbol('SESSION_CLOCK');
// SESSION_TTL từ cấu hình (DSN-1/DM-10, IC-07), tính bằng giây.
export const SESSION_TTL_SECONDS = Symbol('SESSION_TTL_SECONDS');

export interface OpenedSession {
  // Giá trị duy nhất ra khỏi máy chủ, nằm trong cookie; DB chỉ giữ băm của nó.
  token: string;
  expiresAt: Date;
  // DSN-1/DM-09: cùng mốc với acknowledged_at của thông báo được báo trong phiên này (DSN-1/RZ-15).
  createdAt: Date;
  cookie: string;
}

const TOKEN_BYTES = 32;
// 32 byte base64url không đệm = 43 ký tự; mọi thứ khác không bao giờ là token của app nên khỏi hỏi DB.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

const hashToken = (token: string): Buffer => createHash('sha256').update(token).digest();

@Injectable()
export class SessionService {
  constructor(
    private readonly repository: SessionRepository,
    @Inject(SESSION_TTL_SECONDS) private readonly ttlSeconds: number,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
  ) {}

  // DSN-1/DM-08..DM-10: expires_at = created_at + SESSION_TTL; chỉ đường mở phiên (API-01) được gọi hàm này.
  async create(accountId: string, tx?: Tx): Promise<OpenedSession> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const createdAt = this.clock.now();
    const expiresAt = new Date(createdAt.getTime() + this.ttlSeconds * 1000);
    await this.repository.insert(hashToken(token), accountId, createdAt, expiresAt, tx);
    return { token, expiresAt, createdAt, cookie: sessionCookie(token, expiresAt) };
  }

  // DSN-1/RZ-10: kết thúc mọi phiên của một tài khoản. PHẢI gọi trong cùng giao dịch với đổi hoặc đặt lại mật khẩu, đổi vai trò, đổi hub, tắt
  // tài khoản; KHÔNG gọi khi đổi display_name. Xóa cứng tài khoản xóa phiên qua cascade (không cần gọi).
  endAll(tx: Tx, accountId: string): Promise<void> {
    return this.repository.revokeAll(accountId, tx);
  }

  // DSN-1/RZ-10: retire hub kết thúc phiên của mọi alias của hub, cùng giao dịch với việc retire.
  endAllForHub(tx: Tx, hubId: string): Promise<void> {
    return this.repository.revokeAllForHub(hubId, tx);
  }

  // SPEC-1/R-09: thu hồi phiên của token; token sai định dạng hay không có dòng thì không có gì để thu hồi (null), không phải lỗi.
  async revoke(token: string, tx: Tx): Promise<string | null> {
    if (!TOKEN_FORMAT.test(token)) return null;
    return this.repository.revoke(hashToken(token), tx);
  }

  // SPEC-1/R-05, R-07: chỉ token có dòng trong `session` và chưa hết hạn.
  resolve(token: string): Promise<LiveSession | null> {
    if (!TOKEN_FORMAT.test(token)) return Promise.resolve(null);
    return this.repository.findLive(hashToken(token), this.clock.now());
  }
}
