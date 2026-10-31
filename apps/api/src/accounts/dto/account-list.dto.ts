import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

// DSN-1/API-30: query chỉ có page và filter; mọi tham số khác bị ValidationPipe (forbidNonWhitelisted) từ chối 400.
export class AccountListQueryDto {
  // Trang đếm từ 1, số nguyên thập phân thuần.
  @IsOptional()
  @Matches(/^[1-9]\d{0,8}$/)
  page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  filter?: string;
}

export type AccountListRole = 'alias' | 'admin';
export type AccountListState = 'enabled' | 'disabled' | 'setup_incomplete' | 'cleanup_pending';

// SPEC-2/R-01, DSN-1/RZ-22: DTO liệt kê trắng sáu trường; không có password_hash, password_version hay bí mật nào. Hub là null khi tài khoản không có hub.
export interface AccountListItem {
  id: string;
  address: string;
  display_name: string;
  hub: { id: string; address: string } | null;
  role: AccountListRole;
  state: AccountListState;
}

export interface AccountListResponse {
  items: AccountListItem[];
  total: number;
}
