import { ArrayNotEmpty, IsArray, IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

// DSN-1/API-76. SPEC-3/R-10, DSN-1/RZ-54: To bắt buộc và mọi địa chỉ phải đúng cú pháp (400); subject và bodyText có thể rỗng;
// không đặt giới hạn số người nhận (không ArrayMaxSize).
export class SendMailDto {
  @IsString()
  @IsNotEmpty()
  idempotencyKey!: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsEmail({}, { each: true })
  to!: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  cc?: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  bcc?: string[];

  @IsString()
  subject!: string;

  @IsString()
  bodyText!: string;
}
