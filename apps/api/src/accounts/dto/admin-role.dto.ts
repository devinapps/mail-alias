import { IsBoolean, IsOptional } from 'class-validator';

// DSN-1/API-09: xác nhận tùy chọn và phải là boolean thật; chỉ `true` mới là xác nhận (kiểm ở server, SPEC-1/R-17). Trường thừa bị từ chối.
export class GrantAdminRoleDto {
  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;
}
