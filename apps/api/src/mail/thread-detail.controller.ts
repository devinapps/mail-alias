import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { Allow, IsIn } from 'class-validator';
import { aliasObjectNotFound, IsolatedObject } from '../common/guards/alias-isolation.guard';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { MAIL_OBJECT } from './mail-ownership.lookup';
import { MAIL_VIEWS, type MailView } from './mail-view';
import { type MessageBody, type ThreadDetail, ThreadDetailService } from './thread-detail.service';

// Query của API-61: `view` BẮT BUỘC, cùng năm giá trị với danh sách (MAIL_VIEWS; thiếu hay sai là 400 từ ValidationPipe, như API-60) để chi tiết chỉ dựng từ
// thư của view đang mở. `focus` là id thư: kiểu và định dạng do handler kiểm (sai thì 404 cùng thân như id lạ, SPEC-3/R-04), nên ở đây chỉ khai để
// ValidationPipe (forbidNonWhitelisted) không từ chối nó; mọi query khác bị từ chối 400.
export class ThreadDetailQueryDto {
  @IsIn(MAIL_VIEWS)
  view!: MailView;

  @Allow()
  focus?: unknown;
}

// DSN-1/API-61, API-62. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra (alias_id, id) trước handler; id không thuộc alias,
// không tồn tại hay sai định dạng nhận cùng 404 "not found" ở đó. SPEC-3/R-29: @Roles('alias') cho các lớp còn lại.
@Roles('alias')
@Controller('api/mail')
export class ThreadDetailController {
  constructor(private readonly details: ThreadDetailService) {}

  @IsolatedObject(MAIL_OBJECT.thread, 'threadId')
  @Get('threads/:threadId')
  thread(@Req() request: object, @Param('threadId') threadId: string, @Query() { view, focus }: ThreadDetailQueryDto): Promise<ThreadDetail> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    // `view` đã qua ThreadDetailQueryDto (bắt buộc, năm giá trị như danh sách, sai hay thiếu là 400); chi tiết chỉ dựng từ thư của view đó.
    // focus là id thư: có mặt mà không phải một chuỗi không rỗng (rỗng, lặp hay dạng mảng) là id sai định dạng, cùng 404 (SPEC-3/R-04).
    if (focus !== undefined && (typeof focus !== 'string' || focus === '')) throw aliasObjectNotFound();
    return this.details.thread(session, threadId, view, focus);
  }

  @IsolatedObject(MAIL_OBJECT.message, 'messageId')
  @Get('messages/:messageId/body')
  body(@Req() request: object, @Param('messageId') messageId: string): Promise<MessageBody> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.details.body(session, messageId);
  }
}
