import { Body, Controller, HttpCode, Inject, Injectable, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import type { Pool } from 'pg';
import { AuditAction } from '../../audit/audit-action.decorator';
import { AppError } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { PG_POOL } from '../../db/db.module';
import { ANNOUNCEMENT_NO_RECIPIENTS, AnnouncementValidator, announcementRejected } from './announcement.validator';

// DSN-1/API-56: body {subject, body, confirm, retry_of?}. Mọi giá trị được kiểm trong AnnouncementValidator (sai kiểu hay thiếu coi như rỗng); DTO chỉ khai
// tên trường để ValidationPipe toàn cục (whitelist + forbidNonWhitelisted) không chặn trước và vẫn từ chối trường thừa.
class AnnouncementDto {
  @Allow()
  subject?: unknown;

  @Allow()
  body?: unknown;

  @Allow()
  confirm?: unknown;

  @Allow()
  retry_of?: unknown;
}

// DSN-1/RZ-38: N = DISTINCT lower(address) WHERE state = 'enabled' AND role = 'alias'. Admin, alias disabled, setup_incomplete và cleanup_pending không được đếm.
@Injectable()
export class AnnouncementRecipients {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async count(): Promise<number> {
    const { rows } = await this.pool.query<{ n: string }>("SELECT count(DISTINCT lower(address)) AS n FROM account WHERE state = 'enabled' AND role = 'alias'");
    return Number(rows[0]!.n);
  }
}

const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';

// SPEC-2/P-08, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là actor
// (tiêu đề và nội dung không bao giờ vào audit hay log).
@Roles('admin')
@Controller('api/admin/announcements')
export class AnnouncementsController {
  constructor(
    private readonly validator: AnnouncementValidator,
    private readonly recipients: AnnouncementRecipients,
  ) {}

  @Post()
  @HttpCode(200)
  @AuditAction('send_announcement')
  async announce(@Body() dto: AnnouncementDto): Promise<{ n: number; prompt: string }> {
    // SPEC-2/R-17, DSN-1/RZ-38: bảng quyết định theo thứ tự hàng; đầu vào sai thì từ chối trước khi đếm, trước mọi INSERT và mọi lời gọi Google.
    const checked = this.validator.validate(dto);
    if (!checked.ok) throw announcementRejected(checked.code);
    const n = await this.recipients.count();
    if (n === 0) throw announcementRejected(ANNOUNCEMENT_NO_RECIPIENTS);
    // Chỉ confirm === true mới đi tiếp tới việc gửi; mọi giá trị khác (thiếu, false, sai kiểu) chỉ hỏi xác nhận nên không bao giờ gửi nhầm.
    // Việc gửi (confirm=true) do PLAN-3/TK-23 hiện thực; tới lúc đó nhận 501, không ghi gì và không gọi Google.
    if (dto.confirm === true) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    return { n, prompt: `Gửi ${checked.value.subject} tới ${n} alias?` };
  }
}
