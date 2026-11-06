import { Controller, Get, Query, Req } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { DriveSearchService, type DriveSearchResult } from './drive-search.service';
import { DRIVE_SORTS, DRIVE_VIEWS, DriveReadService, type DriveList, type DriveOrder, type DriveSort, type DriveView } from './drive-read.service';

// DSN-3/API-01: fixtures/drive-list.request.json. SPEC-9/R-03: view chỉ nhận một trong bốn giá trị; lạ hay thiếu là 400 (ValidationPipe).
export class DriveListQueryDto {
  @IsIn(DRIVE_VIEWS)
  view!: DriveView;

  @IsOptional()
  @IsString()
  @Length(1, 1024)
  folder?: string;

  @IsOptional()
  @IsIn(DRIVE_SORTS)
  sort?: DriveSort;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: DriveOrder;

  @IsOptional()
  @IsString()
  @Length(1, 2048)
  pageToken?: string;
}

// DSN-3/API-02: fixtures/drive-search.request.json. SPEC-9/R-22: q rỗng hay thiếu là 400 (ValidationPipe).
export class DriveSearchQueryDto {
  @IsString()
  @Length(1, 1024)
  q!: string;

  @IsOptional()
  @IsString()
  @Length(1, 2048)
  pageToken?: string;
}

// DSN-3/CMP-01, RZ-03. SPEC-9/R-03, SPEC-1/R-16: SessionGuard toàn cục (401 không phiên) và @Roles('alias') (admin 403) trước mọi lời gọi Google.
@Roles('alias')
@Controller('api/drive')
export class DriveController {
  private readonly searches: DriveSearchService;

  constructor(private readonly reads: DriveReadService) {
    this.searches = new DriveSearchService(reads);
  }

  @Get('items')
  items(@Req() request: object, @Query() query: DriveListQueryDto): Promise<DriveList> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.reads.list(session.accountId, query);
  }

  // DSN-3/API-02, RZ-22.
  @Get('search')
  search(@Req() request: object, @Query() query: DriveSearchQueryDto): Promise<DriveSearchResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.searches.search(session.accountId, query.q, query.pageToken);
  }
}
