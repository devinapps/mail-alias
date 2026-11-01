import { Body, Controller, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../audit/audit-action.decorator';
import { Roles } from '../common/guards/roles.guard';
import { normalizeAddress } from './account.repository';
import { AdminLoginService, type CreateAdminResult } from './admin-login.service';
import { CreateAccountValidator, invalidAccountInput } from './create-account.validator';

// DSN-1/API-32: body {address, display_name, password}, không có hub. Mọi giá trị được kiểm trong CreateAccountValidator để mọi lỗi về chung một 400
// (SPEC-2/R-02); DTO chỉ khai tên trường cho ValidationPipe toàn cục (cùng cách với route tạo alias), trường thừa (hub_id, role, ...) vẫn bị từ chối.
class CreateAdminDto {
  @Allow()
  address?: unknown;

  @Allow()
  display_name?: unknown;

  @Allow()
  password?: unknown;
}

// SPEC-2/P-02, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là địa chỉ đã chuẩn hóa.
@Roles('admin')
@Controller('api/admin/admins')
export class AdminsController {
  constructor(
    private readonly validator: CreateAccountValidator,
    private readonly adminLogins: AdminLoginService,
  ) {}

  // Mã 201 mặc định của POST nên không cần @HttpCode.
  @Post()
  @AuditAction('create_admin', {
    target: (request) => {
      const address = (request.body as { address?: unknown } | undefined)?.address;
      return typeof address === 'string' ? normalizeAddress(address) : undefined;
    },
  })
  async create(@Body() body: CreateAdminDto): Promise<CreateAdminResult> {
    // SPEC-2/R-02: cùng kiểm đầu vào như alias nhưng không hub; sai thì một 400 gom mọi lỗi, trước mọi INSERT và mọi lời gọi Google.
    const checked = this.validator.validate('admin', body);
    if (!checked.ok) throw invalidAccountInput(checked.errors);
    return this.adminLogins.create(checked.value);
  }
}
