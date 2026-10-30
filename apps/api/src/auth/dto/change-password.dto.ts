import { IsString } from 'class-validator';

// DSN-1/API-04: cả hai trường bắt buộc và là chuỗi; xác nhận mật khẩu mới được kiểm ở client (SPEC-1/R-11). Trường thừa bị ValidationPipe từ chối.
export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  newPassword!: string;
}
