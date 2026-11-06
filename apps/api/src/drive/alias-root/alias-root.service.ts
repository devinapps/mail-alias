import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Tx } from '../../db/transaction';
import { DriveApiError, DriveClient, type DriveRef } from '../../google/drive.client';
import { GOOGLE_FLOW, type GoogleFlow } from '../../google/google-flow';
import { escapeQueryValue, ownerQuery, ownerTag } from '../owner-tag';
import { AliasDriveRootRepository } from './alias-root.repository';

export class AliasDriveOwnerMissingError extends Error {
  constructor() {
    super('Tài khoản không phải alias có hub');
    this.name = 'AliasDriveOwnerMissingError';
  }
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const ROOT_KEY = 'root';
const ROOT_QUERY = `appProperties has { key='${ROOT_KEY}' and value='1' }`;

type OwnerRef = DriveRef & { address: string };

// DSN-3/CMP-02, RZ-01: thư mục gốc của alias trên My Drive của hub; tạo lúc cấp phát (bước `drive_folder`) và tạo bù hay gắn lại lúc mở.
// Có ensureDriveFolder/hasDriveFolder để GoogleWorkspacePreparer dùng thẳng cho bước `drive_folder`.
@Injectable()
export class AliasDriveRootService {
  private readonly logger = new Logger(AliasDriveRootService.name);

  constructor(
    @Inject(AliasDriveRootRepository) private readonly repository: AliasDriveRootRepository,
    @Inject(DriveClient) private readonly client: DriveClient,
  ) {}

  // Id thư mục gốc; dòng còn và thư mục còn (không trong Trash) thì dùng lại, không thì xử lý trong khóa `drv:`.
  async ensure(accountId: string): Promise<string> {
    const ref = await this.ref(accountId);
    const known = await this.repository.folderId(accountId);
    if (known !== null && (await this.alive(ref, known))) return known;
    // SPEC-9/R-01: đọc lại trong khóa; vẫn thiếu thì gắn lại theo thẻ, không thấy mới tạo đúng một.
    return this.repository.withRootLock(accountId, async (tx) => {
      const current = await this.repository.folderId(accountId, tx);
      if (current !== null && current !== known && (await this.alive(ref, current))) return current;
      return this.reattachOrCreate(tx, accountId, ref);
    });
  }

  async exists(accountId: string): Promise<boolean> {
    const folderId = await this.repository.folderId(accountId);
    return folderId !== null && (await this.alive(await this.ref(accountId), folderId));
  }

  async ensureDriveFolder(_flow: GoogleFlow, target: { address: string }): Promise<void> {
    await this.ensure(await this.accountId(target.address));
  }

  async hasDriveFolder(_flow: GoogleFlow, target: { address: string }): Promise<boolean> {
    return this.exists(await this.accountId(target.address));
  }

  private async accountId(address: string): Promise<string> {
    const id = await this.repository.accountIdByAddress(address);
    if (id === null) throw new AliasDriveOwnerMissingError();
    return id;
  }

  private async ref(accountId: string): Promise<OwnerRef> {
    const owner = await this.repository.owner(accountId);
    if (owner === null) throw new AliasDriveOwnerMissingError();
    return { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress, address: owner.address };
  }

  // SPEC-9/R-01: thư mục 404 hay trong Trash coi như mất.
  private async alive(ref: DriveRef, folderId: string): Promise<boolean> {
    try {
      const file = await this.client.getFile(ref, folderId, 'id,trashed');
      return file.trashed !== true;
    } catch (error) {
      if (error instanceof DriveApiError && error.status === 404) return false;
      throw error;
    }
  }

  // SPEC-9/R-01: tìm gốc theo thẻ; nhiều gốc thì dùng cái createdTime cũ nhất, chuyển mục con của gốc mới hơn vào đó và ghi cảnh báo.
  private async reattachOrCreate(tx: Tx, accountId: string, ref: OwnerRef): Promise<string> {
    const roots = await this.listAll(ref, `${ownerQuery(accountId)} and ${ROOT_QUERY} and mimeType = '${FOLDER_MIME}' and trashed = false`, 'createdTime');
    const [oldest, ...newer] = roots;
    let folderId: string;
    if (oldest === undefined) {
      // SPEC-9/R-01: thư mục tên là địa chỉ alias trong My Drive của hub, mang thẻ chủ sở hữu và `root=1`.
      const created = await this.client.createFile(ref, { name: ref.address, mimeType: FOLDER_MIME, appProperties: { ...ownerTag(accountId), [ROOT_KEY]: '1' } });
      folderId = created.id;
    } else {
      folderId = oldest.id;
      if (newer.length > 0) {
        this.logger.warn(`Alias ${accountId} có ${roots.length} thư mục gốc Drive; dùng ${oldest.id} (cũ nhất), gộp mục con của ${newer.map((f) => f.id).join(', ')}`);
        for (const extra of newer) {
          const children = await this.listAll(ref, `'${escapeQueryValue(extra.id)}' in parents`);
          for (const child of children) await this.client.updateFile(ref, child.id, {}, { addParents: oldest.id, removeParents: extra.id });
        }
      }
    }
    await this.repository.upsert(tx, accountId, folderId);
    return folderId;
  }

  private async listAll(ref: DriveRef, q: string, orderBy?: string): Promise<{ id: string }[]> {
    const files: { id: string }[] = [];
    let pageToken: string | undefined;
    do {
      const page = await this.client.listFiles(ref, { q, pageSize: 1000, fields: 'nextPageToken,files(id)', ...(orderBy === undefined ? {} : { orderBy }), ...(pageToken === undefined ? {} : { pageToken }) });
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return files;
  }
}
