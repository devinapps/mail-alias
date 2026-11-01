import { Body, Controller, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../audit/audit-action.decorator';
import { AppError } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { normalizeAddress } from './account.repository';
import { CreateAccountValidator, invalidAccountInput } from './create-account.validator';
import { AliasResendService, type ResendAliasOutcome } from '../provisioning/alias-resend.service';
import { AliasProvisioningService, type CreateAliasOutcome } from '../provisioning/alias-provisioning.service';
import { CREATE_ACCOUNT_PORT, type CreateAccountPort, type CreateAliasResult } from './ports';

// DSN-1/API-31: body {address, display_name, hub_id, password}. Mọi giá trị được kiểm trong CreateAccountValidator để MỌI lỗi (kể cả sai kiểu hay thiếu trường)
// về chung một phản hồi 400 (SPEC-2/R-02); DTO chỉ khai tên trường để ValidationPipe toàn cục (whitelist + forbidNonWhitelisted) không chặn
// trước và vẫn từ chối trường thừa (role, isAdmin, ...).
class CreateAliasDto {
  @Allow()
  address?: unknown;

  @Allow()
  display_name?: unknown;

  @Allow()
  hub_id?: unknown;

  @Allow()
  password?: unknown;
}

// DSN-1/API-33: không có input; `hub_id` tùy chọn chỉ để nhận ra yêu cầu đổi hub (bị từ chối, SPEC-2/R-04).
class RetryAliasDto {
  @Allow()
  hub_id?: unknown;
}

const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';

// SPEC-2/P-02, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là địa chỉ đã chuẩn hóa.
@Roles('admin')
@Controller('api/admin/aliases')
export class AliasesController {
  constructor(
    private readonly validator: CreateAccountValidator,
    // Cổng thay thế (test hay module khác cấp); ưu tiên hơn bản của AccountsModule.
    @Optional() @Inject(CREATE_ACCOUNT_PORT) private readonly createAccount?: CreateAccountPort,
    // PLAN-3/TK-15: bản thật (kiểm directory, giữ chỗ, INSERT, cấp phát, ready). AccountsModule chỉ dựng khi module Google và WorkspacePreparer có mặt;
    // không có cả hai thì đầu vào hợp lệ nhận 501, không ghi gì, không gọi Google.
    @Optional() @Inject(AliasProvisioningService) private readonly provisioning?: AliasProvisioningService,
    // PLAN-3/TK-16: gửi lại cấp phát; chưa có provider thì route trả 501 (TK-53 nối vào AccountsModule).
    @Optional() @Inject(AliasResendService) private readonly resender?: AliasResendService,
  ) {}

  @Post()
  @HttpCode(202)
  @AuditAction('create_alias', {
    target: (request) => {
      const address = (request.body as { address?: unknown } | undefined)?.address;
      return typeof address === 'string' ? normalizeAddress(address) : undefined;
    },
  })
  async create(@Body() body: CreateAliasDto): Promise<CreateAliasOutcome | CreateAliasResult> {
    // SPEC-2/R-02, DSN-1/RZ-23: kiểm trước mọi INSERT và mọi lời gọi Google; sai thì một 400 gom mọi lỗi.
    const checked = this.validator.validate('alias', body);
    if (!checked.ok) throw invalidAccountInput(checked.errors);
    const creator = this.createAccount ?? this.provisioning;
    if (creator === undefined) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    const { address, displayName, password, hubId } = checked.value;
    return creator.createAlias({ address, displayName, password, hubId: hubId! });
  }

  // DSN-1/API-33, SPEC-2/R-04, R-23: gửi lại cấp phát; audit target mặc định là :id.
  @Post(':id/retry')
  @HttpCode(202)
  @AuditAction('retry_alias')
  retry(@Param('id') id: string, @Body() body: RetryAliasDto): Promise<ResendAliasOutcome> {
    if (this.resender === undefined) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    // hub_id không phải chuỗi cũng là yêu cầu đổi hub: so khớp nghiêm ngặt trong service nên truyền nguyên giá trị.
    return this.resender.resend(id, body?.hub_id as string | undefined);
  }
}
