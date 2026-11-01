import { Body, Controller, Delete, Head, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { UploadService } from './upload.service';

const STREAM_TYPE = 'application/offset+octet-stream';

export class CreateUploadDto {
  @IsString()
  @MinLength(1)
  draftId!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsInt()
  @Min(0)
  size!: number;

  @IsOptional()
  @IsString()
  contentType?: string;
}

// DSN-1/API-72, API-73, API-74. SPEC-3/R-20, SPEC-1/R-16: @Roles('alias'); tệp của alias khác nhận 404 như không có.
@Roles('alias')
@Controller('api/mail/uploads')
export class UploadController {
  constructor(private readonly uploads: UploadService) {}

  @Post()
  async create(@Req() request: object, @Body() body: CreateUploadDto): Promise<{ uploadId: string; offset: number }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.uploads.create(session.accountId, { draftId: body.draftId, name: body.name, size: body.size, contentType: body.contentType ?? 'application/octet-stream' });
  }

  @Patch(':uploadId')
  @HttpCode(200)
  async append(@Req() request: IncomingMessage & AsyncIterable<Buffer>, @Res({ passthrough: true }) response: ServerResponse,@Param('uploadId') uploadId: string): Promise<{ offset: number }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    // Thân là byte thô: bộ đọc JSON chỉ chạm application/json, nên kiểu nội dung phải đúng để thân còn nguyên cho luồng.
    if (request.headers['content-type'] !== STREAM_TYPE) throw new AppError(ErrorCode.BAD_REQUEST, 400);
    const header = request.headers['upload-offset'];
    if (typeof header !== 'string' || !/^\d+$/.test(header)) throw new AppError(ErrorCode.BAD_REQUEST, 400);
    const offset = await this.uploads.append(session.accountId, uploadId, Number(header), request).catch((error: unknown) => {
      // Vượt giới hạn: request đã được xả, đóng kết nối sau 413.
      if (error instanceof AppError && error.getStatus() === 413) response.setHeader('Connection', 'close');
      throw error;
    });
    response.setHeader('Upload-Offset', String(offset));
    return { offset };
  }

  // DSN-1/API-75: gỡ tệp, xóa bản tạm và trả hạn mức ngay; của alias khác 404 (SPEC-3/R-20).
  @Delete(':uploadId')
  @HttpCode(204)
  async remove(@Req() request: object, @Param('uploadId') uploadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    await this.uploads.remove(session.accountId, uploadId);
  }

  @Head(':uploadId')
  @HttpCode(200)
  async offset(@Req() request: object, @Res({ passthrough: true }) response: ServerResponse, @Param('uploadId') uploadId: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    response.setHeader('Upload-Offset', String(await this.uploads.offset(session.accountId, uploadId)));
    response.setHeader('Cache-Control', 'no-store');
  }
}
