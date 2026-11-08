import { Body, Controller, Get, HttpCode, Inject, Injectable, type DynamicModule, Module, Optional, Param, Post, Req, type Provider, Res } from '@nestjs/common';
import { Allow } from 'class-validator';
import type { Pool } from 'pg';
import { AuditAction } from '../../audit/audit-action.decorator';
import { AuditModule } from '../../audit/audit.module';
import { AppError } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { getSession } from '../../common/guards/session.guard';
import { DbModule, PG_POOL } from '../../db/db.module';
import { AnnouncementSender, type AnnouncementStatus } from './announcement-sender.service';
import { LinkedMailboxChecker } from './linked-mailbox.checker';
import { LinkedMailboxStartup } from './linked-mailbox.startup';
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
    // Không có người gửi (module chưa nối Google) thì confirm=true trả 501 như trước.
    @Optional() @Inject(AnnouncementSender) private readonly sender?: AnnouncementSender,
  ) {}

  @Post()
  @HttpCode(200)
  @AuditAction('send_announcement')
  async announce(
    @Body() dto: AnnouncementDto,
    @Req() request: object,
    @Res({ passthrough: true }) response: { status(code: number): unknown },
  ): Promise<{ n: number; prompt: string } | { announcement_id: string }> {
    // SPEC-2/R-17, DSN-1/RZ-38: bảng quyết định theo thứ tự hàng; đầu vào sai thì từ chối trước khi đếm, trước mọi INSERT và mọi lời gọi Google.
    const checked = this.validator.validate(dto);
    if (!checked.ok) throw announcementRejected(checked.code);
    // SPEC-6/R-22: chỉ khi hỏi xác nhận (confirm khác true) kèm retry_of thì N đếm alias lỗi của đợt đó còn enabled (cần người gửi; không có thì đếm như trước).
    const retry = dto.confirm !== true && dto.retry_of !== undefined && dto.retry_of !== null && this.sender !== undefined;
    const n = retry ? await this.sender!.retryCount(dto.retry_of) : await this.recipients.count();
    if (n === 0) throw announcementRejected(ANNOUNCEMENT_NO_RECIPIENTS);
    // Chỉ confirm === true mới đi tiếp tới việc gửi; mọi giá trị khác (thiếu, false, sai kiểu) chỉ hỏi xác nhận nên không bao giờ gửi nhầm.
    // DSN-1/API-56 confirm=true: 202 {announcement_id}; việc gửi do AnnouncementSender (PLAN-3/TK-23). Thiếu người gửi thì 501, không ghi gì và không gọi Google.
    if (dto.confirm === true) {
      if (this.sender === undefined) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
      const announcementId = await this.sender.start(getSession(request)!.accountId, checked.value.subject, checked.value.body, dto.retry_of);
      response.status(202);
      return { announcement_id: announcementId };
    }
    return { n, prompt: `Gửi ${checked.value.subject} tới ${n} alias?` };
  }
}

// SPEC-2/P-08, DSN-1/API-57: trạng thái một đợt (không ghi audit: chỉ đọc).
@Roles('admin')
@Controller('api/admin/announcements')
export class AnnouncementStatusController {
  constructor(@Optional() @Inject(AnnouncementSender) private readonly sender?: AnnouncementSender) {}

  @Get(':id')
  async status(@Param('id') id: string): Promise<AnnouncementStatus> {
    if (this.sender === undefined) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    return this.sender.status(id);
  }
}

// PLAN-3/TK-23: AnnouncementsModule (announcements.module.ts, ngoài Files của task) chưa có người gửi. Module này thay nó khi nối vào AppModule:
// `imports` mang module Google (DirectoryClient, GoogleAuthService, GmailMailClient); `providers` mặc định là LinkedMailboxChecker (PLAN-3/TK-22) và
// LinkedMailboxStartup, test thay bằng bản giả.
@Module({})
export class AnnouncementsSendingModule {
  static register(options: { imports: DynamicModule[]; providers?: Provider[] }): DynamicModule {
    return {
      module: AnnouncementsSendingModule,
      imports: [DbModule, AuditModule, ...options.imports],
      controllers: [AnnouncementsController, AnnouncementStatusController],
      providers: [AnnouncementValidator, AnnouncementRecipients, AnnouncementSender, ...(options.providers ?? [LinkedMailboxChecker, LinkedMailboxStartup])],
    };
  }
}
