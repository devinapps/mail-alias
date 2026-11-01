import { Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { IsolatedObject } from '../common/guards/alias-isolation.guard';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { AttachmentLinkService } from './attachment-list';
import { MAIL_OBJECT } from './mail-ownership.lookup';

// DSN-1/API-78. SPEC-3/R-04, R-20, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra thư trước handler (thư của alias khác, id lạ, id sai dạng: 404 cùng thân);
// part không có hoặc không phải đính kèm: 404 ở dịch vụ. SPEC-3/R-29: @Roles('alias').
@Roles('alias')
@Controller('api/mail')
export class AttachmentsController {
  constructor(private readonly links: AttachmentLinkService) {}

  @IsolatedObject(MAIL_OBJECT.message, 'messageId')
  @HttpCode(200)
  @Post('messages/:messageId/attachments/:attachmentId/link')
  link(@Req() request: object, @Param('messageId') messageId: string, @Param('attachmentId') attachmentId: string): Promise<{ url: string }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.links.createLink(session, messageId, attachmentId);
  }
}
