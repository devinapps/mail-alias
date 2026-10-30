import { Injectable } from '@nestjs/common';
import type { Session, SessionReader } from '../common/guards/session.guard';
import { readSessionToken } from './session-cookie';
import { SessionService } from './session.service';

// Cổng đọc phiên của SessionGuard (PLAN-1/TK-12): cookie phiên của app → băm → dòng `session` còn hạn. Mọi thứ khác là null (401).
@Injectable()
export class CookieSessionReader implements SessionReader {
  constructor(private readonly sessions: SessionService) {}

  async read(request: object): Promise<Session | null> {
    const token = readSessionToken(request);
    if (token === undefined) return null;
    return await this.sessions.resolve(token);
  }
}
