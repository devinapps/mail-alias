import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, Length } from 'class-validator';
import type { ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { Roles } from '../../common/guards/roles.guard';
import { getSession, unauthorized } from '../../common/guards/session.guard';
import { ContentService, type DownloadLink, type PreviewInfo } from './content.service';
import { DRIVE_LINK_MAX_IDS } from './drive-link';

// DSN-3/API-10: fixtures/drive-download.request.json; 1 tới 100 id (DSN-3/RZ-10).
export class DriveDownloadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(DRIVE_LINK_MAX_IDS)
  @IsString({ each: true })
  @Length(1, 1024, { each: true })
  ids!: string[];
}

// DSN-3/CMP-06. SPEC-9/R-03, SPEC-1/R-16: mọi route mang @Roles('alias') như controller /api/drive.
@Roles('alias')
@Controller('api/drive')
export class ContentController {
  constructor(@Inject(ContentService) private readonly content: ContentService) {}

  @Post('downloads')
  @HttpCode(200)
  downloads(@Req() request: object, @Body() body: DriveDownloadDto): Promise<DownloadLink> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.content.createDownload(session.accountId, body.ids);
  }

  @Get('items/:id/preview')
  preview(@Req() request: object, @Param('id') id: string): Promise<PreviewInfo> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.content.preview(session.accountId, id);
  }

  // DSN-3/API-11, RZ-10: link chỉ mở bằng phiên của đúng alias trong claims; alias khác là 404. Không phiên là 401 của SessionGuard và admin là 403
  // (SPEC-9/R-03, SPEC-9/AC-09: mọi route /api/drive mang @Roles('alias')).
  @Get('content/:token')
  async stream(@Req() request: object, @Res() response: ServerResponse, @Param('token') token: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    const { headers, body } = await this.content.open(session.accountId, token);
    response.writeHead(200, headers);
    if (typeof body === 'function') await body(response).catch(() => response.destroy());
    else await pipeline(body, response).catch(() => response.destroy());
  }
}
