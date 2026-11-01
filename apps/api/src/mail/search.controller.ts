import { Controller, Get, Query, Req } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { type SearchPage, SearchService } from './search.service';

// DSN-1/API-80. Chỉ có chuỗi tìm và cursor mờ: không alias, label hay thư mục (SPEC-3/R-03 nên ValidationPipe whitelist từ chối 400).
export class SearchQueryDto {
  @IsString()
  @MaxLength(200)
  q!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1024)
  cursor?: string;
}

// SPEC-3/R-29, DSN-1/RZ-16: @Roles('alias') nên phiên admin nhận 403 từ RolesGuard trước khi vào handler.
@Roles('alias')
@Controller('api/mail')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('search')
  find(@Req() request: object, @Query() query: SearchQueryDto): Promise<SearchPage> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.search.search(session, query.q, query.cursor);
  }
}
