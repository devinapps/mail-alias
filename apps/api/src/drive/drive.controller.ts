import { Body, Controller, Delete, Get, HttpCode, Inject, Optional, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Min } from 'class-validator';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import { DriveSearchService, type DriveSearchResult } from './drive-search.service';
import { DRIVE_SORTS, DRIVE_VIEWS, DriveReadService, type DriveItem, type DriveList, type DriveOrder, type DriveSort, type DriveView } from './drive-read.service';
import { DriveTrashService, type DeleteOutcome, type TrashOutcome } from './drive-trash.service';
import { DriveWriteService } from './drive-write.service';
import { ShareMailer } from './share/share-mailer';
import { ShareService, type PermissionList } from './share/share.service';
import { StarRepository } from './star.repository';
import { UploadService } from './upload/upload.service';
import { DriveUsageService, type DriveUsage } from './usage.service';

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

// DSN-3/API-04: fixtures/drive-folder-create.request.json. Tên rỗng hay quá dài do sanitizeName trả 422 (SPEC-9/R-05), không phải 400.
export class DriveFolderCreateDto {
  @IsString()
  @Length(1, 1024)
  parentId!: string;

  @IsString()
  name!: string;
}

// DSN-3/API-05: fixtures/drive-item-update.request.json.
export class DriveItemUpdateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 1024)
  parentId?: string;

  @IsOptional()
  @IsBoolean()
  starred?: boolean;
}

// DSN-3/API-06, API-07: fixtures/drive-trash.request.json, drive-delete.request.json.
export class DriveItemIdsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 1024, { each: true })
  ids!: string[];
}

// DSN-3/API-08: fixtures/drive-upload-open.request.json. Cỡ quá tối đa là 413 do UploadService (SPEC-9/R-07), không phải 400.
export class DriveUploadOpenDto {
  @IsString()
  @Length(1, 1024)
  parentId!: string;

  @IsString()
  name!: string;

  @IsInt()
  @Min(0)
  size!: number;
}

// DSN-3/API-13: fixtures/drive-share.request.json. Vai trò hay địa chỉ sai do ShareService trả 422 (SPEC-9/R-13), không phải 400.
export class DriveShareDto {
  @IsString()
  @Length(0, 320)
  email!: string;

  @IsString()
  @Length(0, 32)
  role!: string;

  @IsOptional()
  @IsString()
  @Length(0, 5000)
  note?: string;
}

// DSN-3/CMP-01, RZ-03. SPEC-9/R-03, SPEC-1/R-16: SessionGuard toàn cục (401 không phiên) và @Roles('alias') (admin 403) trước mọi lời gọi Google.
@Roles('alias')
@Controller('api/drive')
export class DriveController {
  private readonly searches: DriveSearchService;
  private readonly writes: DriveWriteService;
  private readonly trashes: DriveTrashService;
  private readonly usages: DriveUsageService;
  private readonly uploads: UploadService;
  private readonly shares: ShareService;

  constructor(
    private readonly reads: DriveReadService,
    @Inject(PG_POOL) pool: Pool,
    @Inject(CONFIG) config: AppConfig,
    @Optional() @Inject(GmailMailClient) gmail?: GmailMailClient,
  ) {
    // DSN-3/CMP-07: thư chia sẻ đi qua send-as của hub (DSN-1/CMP-06).
    this.shares = new ShareService(reads, pool, new ShareMailer(gmail));
    this.searches = new DriveSearchService(reads);
    this.writes = new DriveWriteService(reads, new StarRepository(pool));
    this.trashes = new DriveTrashService(reads);
    // DSN-3/DM-12, DM-13: giới hạn đọc từ cấu hình mỗi lần dùng.
    this.usages = new DriveUsageService(reads, () => config.limits.drive_quota_per_alias_bytes);
    this.uploads = new UploadService(pool, reads, this.usages, () => ({
      maxBytes: config.limits.drive_upload_bytes,
      capBytes: config.limits.drive_quota_per_alias_bytes,
      origin: config.web.origin,
    }));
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
    // SPEC-9/R-22: q được trim; chỉ có dấu cách là 400.
    const q = query.q.trim();
    if (q === '') throw new AppError(ErrorCode.BAD_REQUEST, 400);
    return this.searches.search(session.accountId, q, query.pageToken);
  }

  // DSN-3/API-04. SPEC-9/R-19.
  @Post('folders')
  @HttpCode(201)
  createFolder(@Req() request: object, @Body() body: DriveFolderCreateDto): Promise<{ item: DriveItem }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.writes.createFolder(session.accountId, body.parentId, body.name);
  }

  // DSN-3/API-05. SPEC-9/X-04.
  @Patch('items/:id')
  updateItem(@Req() request: object, @Param('id') id: string, @Body() body: DriveItemUpdateDto): Promise<{ item: DriveItem }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.writes.update(session.accountId, id, body);
  }

  // DSN-3/API-06. SPEC-9/R-11, X-01.
  @Post('items/trash')
  @HttpCode(200)
  trash(@Req() request: object, @Body() body: DriveItemIdsDto): Promise<TrashOutcome> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.trashes.trash(session.accountId, body.ids);
  }

  // DSN-3/API-06. SPEC-9/R-11, X-02.
  @Post('items/restore')
  @HttpCode(200)
  restore(@Req() request: object, @Body() body: DriveItemIdsDto): Promise<TrashOutcome> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.trashes.restore(session.accountId, body.ids);
  }

  // DSN-3/API-07. SPEC-9/R-12, X-03.
  @Post('items/delete-forever')
  @HttpCode(200)
  deleteForever(@Req() request: object, @Body() body: DriveItemIdsDto): Promise<DeleteOutcome> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.trashes.deleteForever(session.accountId, body.ids);
  }

  // DSN-3/API-03. SPEC-9/R-08, R-09.
  @Get('usage')
  usage(@Req() request: object): Promise<DriveUsage> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.usages.usage(session.accountId);
  }

  // DSN-3/API-08. SPEC-9/R-07, R-08, R-10.
  @Post('uploads')
  @HttpCode(201)
  openUpload(@Req() request: object, @Body() body: DriveUploadOpenDto): Promise<{ sessionId: string; uploadUrl: string }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.uploads.open(session.accountId, body.parentId, body.name, body.size);
  }

  // DSN-3/API-09. SPEC-9/R-07, R-20.
  @Post('uploads/:sessionId/complete')
  @HttpCode(200)
  completeUpload(@Req() request: object, @Param('sessionId') sessionId: string): Promise<{ item: DriveItem }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.uploads.complete(session.accountId, sessionId);
  }

  // DSN-3/API-13. SPEC-9/R-13, P-04.
  @Get('items/:id/permissions')
  permissions(@Req() request: object, @Param('id') id: string): Promise<PermissionList> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.shares.list(session.accountId, id);
  }

  // DSN-3/API-13. SPEC-9/R-06, R-13, R-14.
  @Post('items/:id/permissions')
  @HttpCode(200)
  share(@Req() request: object, @Param('id') id: string, @Body() body: DriveShareDto): Promise<PermissionList> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.shares.share(session.accountId, id, body);
  }

  // DSN-3/API-13. SPEC-9/R-13: gỡ theo id quyền.
  @Delete('items/:id/permissions/:permissionId')
  removePermission(@Req() request: object, @Param('id') id: string, @Param('permissionId') permissionId: string): Promise<PermissionList> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.shares.remove(session.accountId, id, permissionId);
  }
}
