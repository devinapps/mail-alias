import type { Pool } from 'pg';
import { AppError } from '../../common/errors/error-codes';
import { aliasObjectNotFound } from '../../common/guards/alias-isolation.guard';
import { DriveApiError } from '../../google/drive.client';
import { FOLDER_MIME, type DriveItem, type DriveReadService } from '../drive-read.service';
import { sanitizeName } from '../name';
import { escapeQueryValue, ownerQuery, ownerTag } from '../owner-tag';
import type { DriveUsageService } from '../usage.service';
import { UploadSessionRepository } from './upload-session.repository';

export interface UploadLimits {
  maxBytes: number;
  capBytes: number;
  origin: string;
}

const UPLOAD_KEY = 'upload';

// SPEC-9/R-08, DSN-3/RZ-08: Google báo kho chung đầy là lỗi riêng, khác hạn mức của alias.
const orgStorage = (error: unknown): unknown =>
  error instanceof DriveApiError && error.reason === 'storageQuotaExceeded' ? new AppError('ORG_STORAGE_FULL', 507) : error;

// DSN-3/CMP-05: mở phiên tải resumable trong khóa hạn mức theo alias, xác nhận sau tải, gỡ file sai cỡ.
export class UploadService {
  private readonly sessions: UploadSessionRepository;

  constructor(
    private readonly pool: Pool,
    private readonly reads: DriveReadService,
    private readonly usage: DriveUsageService,
    private readonly limits: () => UploadLimits,
  ) {
    this.sessions = new UploadSessionRepository(pool);
  }

  // DSN-3/API-08.
  async open(accountId: string, parentId: string, rawName: string, size: number): Promise<{ sessionId: string; uploadUrl: string }> {
    const limits = this.limits();
    // SPEC-9/R-07, DSN-3/RZ-07: quá cỡ tối đa bị từ chối trước khi mở phiên.
    if (size > limits.maxBytes) throw new AppError('FILE_TOO_LARGE', 413, { max: limits.maxBytes });
    const name = sanitizeName(rawName);
    if (name.kind === 'empty') throw new AppError('NAME_EMPTY', 422);
    if (name.kind === 'too_long') throw new AppError('NAME_TOO_LONG', 422);
    const { file: parent, own } = await this.reads.loadOwnItem(accountId, parentId);
    if (parent.mimeType !== FOLDER_MIME) throw aliasObjectNotFound();

    // SPEC-9/R-08, DSN-3/RZ-08: trong khóa `quota:` của alias: dùng (Drive) + phiên open dưới 24 giờ + cỡ mới ≤ hạn mức, rồi mới ghi phiên.
    const client = await this.pool.connect();
    let sessionId: string;
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('quota:' || $1))", [accountId]);
      let used: number;
      try {
        used = await this.usage.used(accountId, own);
      } catch {
        throw new AppError('USAGE_UNAVAILABLE', 503);
      }
      const taken = used + (await this.sessions.reserved(client, accountId));
      if (taken + size > limits.capBytes) {
        throw new AppError('QUOTA_EXCEEDED', 409, { needed: size, left: Math.max(0, limits.capBytes - taken), cap: limits.capBytes });
      }
      sessionId = await this.sessions.insert(client, { accountId, folderId: parentId, name: name.name, size });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    // SPEC-9/R-10, DSN-3/RZ-10: phiên cố định tên, thư mục, thẻ và cỡ; trình duyệt chỉ nhận URL phiên.
    try {
      const { sessionUrl } = await this.reads.drive().startResumableUpload(
        own.ref,
        { name: name.name, parents: [parentId], appProperties: { ...ownerTag(accountId), [UPLOAD_KEY]: sessionId } },
        { size, origin: limits.origin },
      );
      return { sessionId, uploadUrl: sessionUrl };
    } catch (error) {
      await this.sessions.finish(sessionId, 'failed');
      throw orgStorage(error);
    }
  }

  // DSN-3/API-09: tìm file theo appProperties `upload`, không theo id trình duyệt gửi; cỡ hay thư mục khác thì gỡ file (SPEC-9/R-07, R-20).
  async complete(accountId: string, sessionId: string): Promise<{ item: DriveItem }> {
    const session = await this.sessions.findOwn(accountId, sessionId);
    if (session === null || session.status !== 'open') throw aliasObjectNotFound();
    const own = await this.reads.own(accountId);
    try {
      const found = await this.reads.drive().listFiles(own.ref, {
        q: `${ownerQuery(accountId)} and appProperties has { key='${UPLOAD_KEY}' and value='${escapeQueryValue(session.id)}' }`,
        fields: 'files(id)',
      });
      const id = found.files[0]?.id;
      const saved = id === undefined ? null : await this.reads.fetchOwn(own.ref, accountId, id);
      if (saved === null) throw aliasObjectNotFound();
      if (Number(saved.size ?? 0) !== Number(session.declared_size) || !(saved.parents ?? []).includes(session.folder_id)) {
        await this.reads.drive().deleteFile(own.ref, saved.id);
        await this.sessions.finish(session.id, 'failed', saved.id);
        throw new AppError('SIZE_MISMATCH', 422);
      }
      await this.sessions.finish(session.id, 'done', saved.id);
      return { item: this.reads.item(saved, false) };
    } catch (error) {
      throw orgStorage(error);
    }
  }
}
