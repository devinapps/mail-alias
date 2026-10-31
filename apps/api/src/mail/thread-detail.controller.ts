import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { aliasObjectNotFound, IsolatedObject } from '../common/guards/alias-isolation.guard';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { MAIL_OBJECT } from './mail-ownership.lookup';
import { type MessageBody, type ThreadDetail, ThreadDetailService } from './thread-detail.service';

// DSN-1/API-61, API-62. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra (alias_id, id) trước handler; id không thuộc alias,
// không tồn tại hay sai định dạng nhận cùng 404 "not found" ở đó. SPEC-3/R-29: @Roles('alias') cho các lớp còn lại.
@Roles('alias')
@Controller('api/mail')
export class ThreadDetailController {
  constructor(private readonly details: ThreadDetailService) {}

  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @Get('threads/:threadId')
  thread(@Req() request: object, @Param('threadId') threadId: string, @Query('focus') focus?: unknown): Promise<ThreadDetail> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    // focus là id thư: có mặt mà không phải một chuỗi không rỗng (rỗng, lặp hay dạng mảng) là id sai định dạng, cùng 404 (SPEC-3/R-04).
    if (focus !== undefined && (typeof focus !== 'string' || focus === '')) throw aliasObjectNotFound();
    return this.details.thread(session, threadId, focus);
  }

  @IsolatedObject(MAIL_OBJECT.message, 'messageId')
  @Get('messages/:messageId/body')
  body(@Req() request: object, @Param('messageId') messageId: string): Promise<MessageBody> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.details.body(session, messageId);
  }
}
