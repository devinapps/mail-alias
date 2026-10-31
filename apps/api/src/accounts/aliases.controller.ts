import { Body, Controller, HttpCode, Inject, Optional, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../audit/audit-action.decorator';
import { AppError } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { normalizeAddress } from './account.repository';
import { CreateAccountValidator, invalidAccountInput } from './create-account.validator';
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

const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';

// SPEC-2/P-02, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là địa chỉ đã chuẩn hóa.
@Roles('admin')
@Controller('api/admin/aliases')
export class AliasesController {
  constructor(
    private readonly validator: CreateAccountValidator,
    // PLAN-3/TK-15 cấp bản thật (kiểm directory, giữ chỗ, INSERT, cấp phát). Chưa có thì đầu vào hợp lệ nhận 501, không ghi gì, không gọi Google.
    @Optional() @Inject(CREATE_ACCOUNT_PORT) private readonly createAccount?: CreateAccountPort,
  ) {}

  @Post()
  @HttpCode(202)
  @AuditAction('create_alias', {
    target: (request) => {
      const address = (request.body as { address?: unknown } | undefined)?.address;
      return typeof address === 'string' ? normalizeAddress(address) : undefined;
    },
  })
  async create(@Body() body: CreateAliasDto): Promise<CreateAliasResult> {
    // SPEC-2/R-02, DSN-1/RZ-23: kiểm trước mọi INSERT và mọi lời gọi Google; sai thì một 400 gom mọi lỗi.
    const checked = this.validator.validate('alias', body);
    if (!checked.ok) throw invalidAccountInput(checked.errors);
    if (this.createAccount === undefined) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    const { address, displayName, password, hubId } = checked.value;
    return this.createAccount.createAlias({ address, displayName, password, hubId: hubId! });
  }
}
