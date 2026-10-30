import { type DynamicModule, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MustChangePasswordGuard } from '../../auth/must-change-password.guard';
import { AliasIsolationGuard } from './alias-isolation.guard';
import { RolesGuard } from './roles.guard';
import { SessionGuard } from './session.guard';

// Thứ tự guard toàn cục, cố định tại một chỗ (Nest chạy APP_GUARD theo thứ tự đăng ký):
// 1. SessionGuard (DSN-1/RZ-06): mặc định bảo vệ mọi route, đặt phiên lên request; không phiên thì 401 trước mọi guard khác.
// 2. AliasIsolationGuard (DSN-1/RZ-90, IC-05): đứng trước RolesGuard để admin vào route vừa @Roles('alias') vừa @IsolatedObject nhận
//    404 cùng thân với id không tồn tại; nếu RolesGuard chạy trước, admin nhận 403 và lộ rằng route/đối tượng này có thật (IC-05, SPEC-4/R-14 "không bao giờ 403").
// 3. RolesGuard (DSN-1/RZ-16): route không gắn @IsolatedObject (controller mail, lịch... chỉ có @Roles('alias')) vẫn trả 403 cho admin.
export const GUARD_PROVIDERS: Provider[] = [
  { provide: APP_GUARD, useClass: SessionGuard },
  // SPEC-1/R-14: tài khoản phải đổi mật khẩu bị 403 trên mọi route trừ các route khai @AllowWhenMustChange(); sau SessionGuard (cần phiên).
  { provide: APP_GUARD, useClass: MustChangePasswordGuard },
  { provide: APP_GUARD, useClass: AliasIsolationGuard },
  { provide: APP_GUARD, useClass: RolesGuard },
];

export interface GuardsModuleOptions {
  // Module cung cấp phụ thuộc của guard, và provider của SESSION_READER và ALIAS_OBJECT_LOOKUP (PLAN-2, PLAN-4 điền vào).
  imports?: ModuleMetadata['imports'];
  providers?: Provider[];
}

// AppModule nối vào bằng register() (PLAN-2/TK-03). Thiếu SESSION_READER thì SessionGuard từ chối mọi route không @Public().
@Module({})
export class GuardsModule {
  static register({ imports = [], providers = [] }: GuardsModuleOptions = {}): DynamicModule {
    return { module: GuardsModule, imports, providers: [...providers, ...GUARD_PROVIDERS] };
  }
}
