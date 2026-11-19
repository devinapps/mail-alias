import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import { PG_POOL } from '../db/db.module';
import { isOwnedBy } from '../drive/owner-tag';
import type { CalendarAttachment } from '../google/calendar.client';
import { DriveApiError, DriveClient, type DriveRef } from '../google/drive.client';
import { GOOGLE_FLOW } from '../google/google-flow';

// SPEC-8/R-29: mỗi sự kiện gắn tối đa 5 tệp.
export const MAX_EVENT_FILES = 5;

const FILE_FIELDS = 'id,name,mimeType,webViewLink,appProperties';

// DSN-2/RZ-29, DSN-3/CMP-04: đọc tệp Drive của alias để gắn vào sự kiện và cấp quyền xem cho khách.
@Injectable()
export class EventFilesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() @Inject(DriveClient) private readonly drive?: DriveClient,
  ) {}

  // SPEC-8/R-29: fileId trùng chỉ giữ một; quá 5 tệp là 422; tệp không mang thẻ của alias bị từ chối như không tồn tại (SPEC-9/R-03).
  async resolve(accountId: string, hubAddress: string, refs: { fileId: string }[]): Promise<(CalendarAttachment & { fileId: string })[]> {
    const ids = [...new Set(refs.map((ref) => ref.fileId))];
    if (ids.length > MAX_EVENT_FILES) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
    if (ids.length === 0) return [];
    const drive = this.client();
    const ref = this.ref(hubAddress);
    const out: (CalendarAttachment & { fileId: string })[] = [];
    for (const id of ids) {
      const file = await drive.getFile(ref, id, FILE_FIELDS).catch((error: unknown) => {
        if (error instanceof DriveApiError && error.status === 404) return null;
        throw error;
      });
      if (file === null || !isOwnedBy(file, accountId) || file.webViewLink === undefined) throw aliasObjectNotFound();
      out.push({ fileId: file.id, fileUrl: file.webViewLink, title: file.name ?? '', mimeType: file.mimeType ?? '' });
    }
    return out;
  }

  // SPEC-8/R-29, DSN-2/RZ-29: cấp reader từng tệp cho từng khách (không thư của Google), đọc lại như DSN-3/RZ-06; trả các khách lỗi.
  // SPEC-9/R-14: hub và alias cùng hub bị bỏ, không báo.
  async share(accountId: string, hubAddress: string, fileIds: string[], guests: string[]): Promise<string[]> {
    if (fileIds.length === 0 || guests.length === 0) return [];
    const targets: string[] = [];
    for (const guest of guests) if (!(await this.sameHub(accountId, hubAddress, guest))) targets.push(guest);
    if (targets.length === 0) return [];
    const drive = this.client();
    const ref = this.ref(hubAddress);
    const failed = new Set<string>();
    for (const fileId of fileIds) {
      const created = new Map<string, string>();
      for (const guest of targets) {
        try {
          created.set(guest, (await drive.createPermission(ref, fileId, { role: 'reader', emailAddress: guest })).id);
        } catch {
          failed.add(guest);
        }
      }
      if (created.size === 0) continue;
      const saved = await drive.listPermissions(ref, fileId).catch(() => []);
      for (const [guest, id] of created) if (!saved.some((p) => p.id === id && p.role === 'reader')) failed.add(guest);
    }
    return targets.filter((guest) => failed.has(guest));
  }

  private async sameHub(accountId: string, hubAddress: string, guest: string): Promise<boolean> {
    if (guest === hubAddress.toLowerCase()) return true;
    const result = await this.pool.query('SELECT 1 FROM account a JOIN account me ON me.hub_id = a.hub_id WHERE me.id = $1 AND lower(a.address) = $2 LIMIT 1', [accountId, guest]);
    return (result.rowCount ?? 0) > 0;
  }

  private ref(hubAddress: string): DriveRef {
    return { flow: GOOGLE_FLOW.hub, mailbox: hubAddress };
  }

  private client(): DriveClient {
    if (this.drive === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.drive;
  }
}
