import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsEmail, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, ValidateNested } from 'class-validator';
import { ID_FORMAT } from './mail-ownership.lookup';

// DSN-1/RZ-57: thư được trả lời; id Gmail dạng hợp lệ (id sai dạng không chạm DB).
export class ReplyDto {
  @IsString()
  @Matches(ID_FORMAT)
  messageId!: string;
}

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

  // DSN-1/API-76, RZ-63: mã các tệp tạm đã tải lên (API-70..74) của bản soạn này.
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  uploadIds?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => ReplyDto)
  reply?: ReplyDto;
}
