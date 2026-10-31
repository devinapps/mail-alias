import { Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { IsolatedObject } from '../common/guards/alias-isolation.guard';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { MAIL_OBJECT } from './mail-ownership.lookup';
import { ReadStateService } from './read-state.service';

// DSN-1/API-63, API-64. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra (alias_id, threadId) trước handler; id không thuộc alias,
// không tồn tại hay sai định dạng nhận cùng 404 "not found" ở đó. SPEC-3/R-29: @Roles('alias') cho các lớp còn lại.
@Roles('alias')
@Controller('api/mail')
export class ReadStateController {
  constructor(private readonly readState: ReadStateService) {}

  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @HttpCode(204)
  @Post('threads/:threadId/read')
  async read(@Req() request: object, @Param('threadId') threadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.readState.markRead(session, threadId);
  }

  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @HttpCode(204)
  @Post('threads/:threadId/unread')
  async unread(@Req() request: object, @Param('threadId') threadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.readState.markUnread(session, threadId);
  }
}
