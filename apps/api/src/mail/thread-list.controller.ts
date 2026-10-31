import { Controller, Get, Query, Req } from '@nestjs/common';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { ThreadListQueryDto } from './mail-view';
import { type ThreadPage, ThreadListService } from './thread-list.service';

// DSN-1/API-60. SPEC-3/R-29, DSN-1/RZ-16: @Roles('alias') nên phiên admin nhận 403 từ RolesGuard (lý do admin_has_no_mailbox) trước khi vào handler.
@Roles('alias')
@Controller('api/mail')
export class ThreadListController {
  constructor(private readonly threads: ThreadListService) {}

  @Get('threads')
  list(@Req() request: object, @Query() query: ThreadListQueryDto): Promise<ThreadPage> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.threads.list(session, query.view, query.cursor);
  }
}
