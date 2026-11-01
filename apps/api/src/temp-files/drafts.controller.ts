import { randomUUID } from 'node:crypto';
import { Controller, Delete, HttpCode, Param, Post, Req } from '@nestjs/common';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { UploadService } from './upload.service';

// DSN-1/API-70, API-71. Bản soạn không có bảng riêng (DM-31): draftId chỉ là mã gom các dòng staged_file.
// SPEC-3/R-20: chỉ tệp của alias gọi bị xóa; mã của alias khác không khớp dòng nào nên không đụng gì.
@Roles('alias')
@Controller('api/mail/drafts')
export class DraftsController {
  constructor(private readonly uploads: UploadService) {}

  @Post()
  create(): { draftId: string } {
    return { draftId: randomUUID() };
  }

  @Delete(':draftId')
  @HttpCode(204)
  async close(@Req() request: object, @Param('draftId') draftId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.uploads.removeDraft(session.accountId, draftId);
  }
}
