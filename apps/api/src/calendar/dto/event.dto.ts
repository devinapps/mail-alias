import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString, Matches, ValidateNested } from 'class-validator';

// Ngày cả ngày (YYYY-MM-DD) hoặc mốc RFC 3339 có độ lệch.
const TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/;

// SPEC-8/R-29, DSN-2/API-03, API-04: tệp Drive gắn vào sự kiện; số tệp (tối đa 5, 422) do EventFilesService kiểm.
// DSN-2/API-04 0.7.0 (SRC-106): {fileId} hay {url}; url chỉ để giữ tệp đang có trên sự kiện mà không có fileId.
export class EventAttachmentRefDto {
  @IsOptional()
  @IsString()
  fileId?: string;

  @IsOptional()
  @IsString()
  url?: string;
}

// DSN-2/API-03. Kiểu và dạng sai là 400 (ValidationPipe); tiêu đề, start, end thiếu hay end trước start do dịch vụ trả 422 (SPEC-8/R-05).
export class CreateEventDto {
  @IsOptional()
  @IsString()
  title?: string | null;

  @IsOptional()
  @Matches(TIME)
  start?: string | null;

  @IsOptional()
  @Matches(TIME)
  end?: string | null;

  @IsBoolean()
  allDay!: boolean;

  @IsArray()
  @IsEmail({}, { each: true })
  guests!: string[];

  @IsOptional()
  @IsString()
  location?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  // SPEC-8/R-13, DSN-2/RZ-13: lặp theo ngày, tuần, tháng, kết thúc theo ngày (UNTIL) hoặc số lần (COUNT).
  @IsOptional()
  @Matches(/^RRULE:FREQ=(DAILY|WEEKLY|MONTHLY)(;INTERVAL=[1-9]\d{0,2})?;(COUNT=[1-9]\d{0,2}|UNTIL=\d{8}(T\d{6}Z)?)$/)
  recurrence?: string | null;

  @IsBoolean()
  addMeet!: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventAttachmentRefDto)
  attachments?: EventAttachmentRefDto[];
}
