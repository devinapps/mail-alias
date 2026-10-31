import { Inject, Injectable, Optional } from '@nestjs/common';
import { DirectoryClient } from '../../google/directory.client';
import { GmailSendAsClient } from '../../google/gmail.client';
import type { GoogleFlow } from '../../google/google-flow';
import { confirmWithReadBack, googleErrorInfo, systemClock, type ReadBackClock, type ReadBackStep } from '../../google/read-back';
import { describeCleanupError, type CleanupLeftover, type CleanupListing, type CleanupResource } from './resource-lister';

// PLAN-3/TK-18, SPEC-2/R-09, DSN-1/RZ-30: gỡ từng tài nguyên Google mà ResourceLister tìm thấy. Mỗi bước chỉ xong khi đọc lại thấy tài
// nguyên đã mất (confirmWithReadBack, 404 là mất, tối đa 10 phút kể từ lần gọi đầu của bước). Một bước lỗi không dừng các bước khác:
// trả danh sách phần còn sót với tên (DSN-1/DM-20) để người gọi ghi clean-up pending; chạy lại lister rồi remover chỉ gặp phần còn sót
// vì phần đã mất không còn được liệt kê. Không giữ và không log token.

// Gỡ user Google (users.delete). DirectoryClient của TK-06 chưa có thao tác này nên remover nhận qua cổng; bản thật là DirectoryClient.deleteUser
// khi nó được thêm.
export interface LinkedAccountDeleter {
  deleteUser(flow: GoogleFlow, userKey: string): Promise<void>;
}

export const LINKED_ACCOUNT_DELETER = Symbol('LINKED_ACCOUNT_DELETER');
export const READ_BACK_CLOCK = Symbol('READ_BACK_CLOCK');

const isNotFound = (error: unknown): boolean => googleErrorInfo(error)?.status === 404;

// Bỏ qua 404: tài nguyên đã mất trước lệnh gỡ thì mục tiêu đã đạt.
const ignoreNotFound = async (remove: () => Promise<unknown>): Promise<void> => {
  try {
    await remove();
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
};

// `exists` hỏi Google tài nguyên còn không; 404 là đã mất. Kết quả là điều `ReadBackStep.read` cần: true khi đã mất.
const gone = (exists: () => Promise<boolean>) => async (): Promise<boolean> => {
  try {
    return !(await exists());
  } catch (error) {
    if (isNotFound(error)) return true;
    throw error;
  }
};

@Injectable()
export class ResourceRemover {
  constructor(
    @Inject(DirectoryClient) private readonly directory: Pick<DirectoryClient, 'getGroup' | 'deleteGroup' | 'getUser' | 'listUserAliases' | 'deleteUserAlias'>,
    @Inject(GmailSendAsClient) private readonly sendAs: Pick<GmailSendAsClient, 'getSendAs' | 'deleteSendAs'>,
    @Inject(LINKED_ACCOUNT_DELETER) private readonly linkedAccounts: LinkedAccountDeleter,
    @Optional() @Inject(READ_BACK_CLOCK) private readonly clock: ReadBackClock = systemClock,
  ) {}

  // Trả phần còn sót: tài nguyên chưa xác nhận mất, cộng tài nguyên lister chưa hỏi được. Rỗng nghĩa là cleanup_ok.
  async removeAll(flow: GoogleFlow, listing: CleanupListing): Promise<CleanupLeftover[]> {
    const leftovers: CleanupLeftover[] = [...listing.unverified];
    for (const resource of listing.resources) {
      try {
        await confirmWithReadBack(this.step(flow, resource), this.clock.now(), { clock: this.clock });
      } catch (error) {
        leftovers.push({ ...resource, lastError: describeCleanupError(error) });
      }
    }
    return leftovers;
  }

  private step(flow: GoogleFlow, item: CleanupResource): ReadBackStep {
    const name = `${item.resource} ${item.detail}`;
    const { address } = item;
    const hub = item.hub ?? '';
    switch (item.resource) {
      case 'group':
        return {
          name,
          write: () => ignoreNotFound(() => this.directory.deleteGroup(flow, address)),
          read: gone(async () => (await this.directory.getGroup(flow, address)).email.toLowerCase() === address),
        };
      case 'plain_alias':
        return {
          name,
          write: () => ignoreNotFound(() => this.directory.deleteUserAlias(flow, hub, address)),
          read: gone(async () => (await this.directory.listUserAliases(flow, hub)).some((entry) => entry.alias.toLowerCase() === address)),
        };
      case 'send_as':
        return {
          name,
          write: () => ignoreNotFound(() => this.sendAs.deleteSendAs({ flow, mailbox: hub }, address)),
          read: gone(async () => {
            await this.sendAs.getSendAs({ flow, mailbox: hub }, address);
            return true;
          }),
        };
      case 'linked_google_account':
        return {
          name,
          write: () => ignoreNotFound(() => this.linkedAccounts.deleteUser(flow, address)),
          read: gone(async () => (await this.directory.getUser(flow, address)).primaryEmail.toLowerCase() === address),
        };
    }
  }
}
