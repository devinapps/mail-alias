import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { IsolatedObject } from '../common/guards/alias-isolation.guard';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { MAIL_OBJECT } from './mail-ownership.lookup';
import { MAIL_VIEWS, type MailView } from './mail-view';
import { ThreadActionsService } from './thread-actions.service';

// DSN-1/API-65: view hiện tại của hội thoại; xóa chỉ áp thư của alias ở view đó (SPEC-3/R-17).
export class TrashBodyDto {
  @IsIn(MAIL_VIEWS)
  view!: MailView;
}

// DSN-1/API-65, API-66, API-67. SPEC-3/R-17: không có route xóa vĩnh viễn nào. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject tra (alias_id, threadId) trước handler.
// SPEC-3/R-29: @Roles('alias').
@Roles('alias')
@Controller('api/mail')
export class ThreadActionsController {
  constructor(private readonly actions: ThreadActionsService) {}

  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @HttpCode(200)
  @Post('threads/:threadId/trash')
  trash(@Req() request: object, @Param('threadId') threadId: string, @Body() body: TrashBodyDto): Promise<{ undoToken: string }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.actions.trash(session, threadId, body.view);
  }

  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @HttpCode(204)
  @Post('threads/:threadId/restore')
  async restore(@Req() request: object, @Param('threadId') threadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.actions.restore(session, threadId);
  }

  // DSN-1/API-68, SPEC-3/R-18: 409 khi hội thoại không có thư ở Spam.
  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @HttpCode(204)
  @Post('threads/:threadId/not-spam')
  async notSpam(@Req() request: object, @Param('threadId') threadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.actions.notSpam(session, threadId);
  }

  // DSN-1/API-69, SPEC-3/R-26: 409 khi hội thoại không có thư ở Imported.
  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @HttpCode(204)
  @Post('threads/:threadId/move-to-inbox')
  async moveToInbox(@Req() request: object, @Param('threadId') threadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.actions.moveToInbox(session, threadId);
  }

  // Token ký gắn alias và hội thoại, nên không qua @IsolatedObject: service trả 404 cùng nội dung cho token sai hay của alias khác.
  @HttpCode(204)
  @Post('undo/:undoToken')
  async undo(@Req() request: object, @Param('undoToken') undoToken: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.actions.undo(session, undoToken);
  }
}
