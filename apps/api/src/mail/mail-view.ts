import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

// SPEC-3/R-03, DSN-1/RZ-47: năm view cố định của API; mọi giá trị khác (kể cả tên label Gmail như INBOX, SPAM, STARRED) bị DTO từ chối bằng 400.
export const MAIL_VIEWS = ['inbox', 'sent', 'spam', 'trash', 'imported'] as const;
export type MailView = (typeof MAIL_VIEWS)[number];

// Query của API-60. Chỉ có view và cursor: địa chỉ hay id alias, label và thư mục không phải trường nên bị ValidationPipe (forbidNonWhitelisted) từ chối 400
// (SPEC-3/R-03). Cursor mờ với trình duyệt; TK-10 giải mã nó.
export class ThreadListQueryDto {
  @IsIn(MAIL_VIEWS)
  view!: MailView;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  cursor?: string;
}
