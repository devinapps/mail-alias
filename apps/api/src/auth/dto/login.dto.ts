import { IsOptional, IsString } from 'class-validator';

// SPEC-1/R-01: địa chỉ hoặc mật khẩu rỗng hay thiếu là thất bại chung, không phải lỗi định dạng, nên cả hai đều tùy chọn.
// Kiểu khác chuỗi và trường thừa vẫn bị ValidationPipe từ chối bằng mã 400.
export class LoginDto {
  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  password?: string;
}
