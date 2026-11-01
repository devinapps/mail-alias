import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { AttachmentLinkService } from '../mail/attachment-list';

// RFC 5987: attr-char không gồm ' ( ) * (encodeURIComponent để chúng nguyên).
const encodeName = (name: string): string => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// SPEC-3/R-20, DSN-1/RZ-64: luôn giao dạng tải về, tên gốc ở filename* (UTF-8) kèm phần dự phòng chỉ ASCII cho client cũ.
export function contentDisposition(name: string): string {
  const shown = name === '' ? 'attachment' : name;
  const fallback = shown.replace(/[^\x20-\x7e]|["\\;%]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeName(shown)}`;
}

// DSN-1/API-79. SPEC-3/R-20, AC-46: Content-Type luôn application/octet-stream (kiểu của đính kèm không bao giờ tới trình duyệt nên a.html và b.svg không mở thành
// trang) cùng nosniff. Link của alias khác hay sai chữ ký: 404; quá hạn: 410. SPEC-3/R-29: @Roles('alias').
@Roles('alias')
@Controller('api/files')
export class FilesController {
  constructor(private readonly links: AttachmentLinkService) {}

  @Get(':token')
  async file(@Req() request: object, @Res() response: ServerResponse, @Param('token') token: string): Promise<void> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    const { name, bytes } = await this.links.download(session, token);
    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': contentDisposition(name),
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, no-store',
    });
    response.end(bytes);
  }
}
