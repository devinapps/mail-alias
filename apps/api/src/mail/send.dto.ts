import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsBoolean, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, ValidateNested } from 'class-validator';
import { COMPOSE_MODES, type ComposeMode } from './compose-prefill';
import { ID_FORMAT } from './mail-ownership.lookup';

// DSN-1/RZ-57: thư được trả lời; id Gmail dạng hợp lệ (id sai dạng không chạm DB).
export class ReplyDto {
  @IsString()
  @Matches(ID_FORMAT)
  messageId!: string;

  // DSN-1/API-76: thiếu thì xử lý như Reply (client cũ chỉ gửi messageId).
  @IsOptional()
  @IsIn(COMPOSE_MODES)
  mode?: ComposeMode;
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

  // DSN-1/RZ-104, SPEC-3/R-36: có chèn chữ ký của alias không; thiếu thì false.
  @IsOptional()
  @IsBoolean()
  signature?: boolean;

  // DSN-1/RZ-104: phần trích thư gốc của trả lời, chuyển tiếp để chữ ký nằm giữa thân và phần trích; thiếu thì chữ ký nằm sau toàn bộ bodyText.
  @IsOptional()
  @IsString()
  quotedText?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ReplyDto)
  reply?: ReplyDto;

  // DSN-1/API-76, SPEC-3/R-15: partId các đính kèm gốc giữ lại khi chuyển tiếp (chỉ nhận với reply.mode = forward).
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  forwardAttachmentIds?: string[];
}
