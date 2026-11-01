import { Inject, Injectable, Optional, type OnApplicationBootstrap } from '@nestjs/common';
import type { Logger } from 'pino';
import { createLogger } from '../../common/logging/logger';
import { LinkedMailboxChecker } from './linked-mailbox.checker';

export const LINKED_MAILBOX_LOGGER = Symbol('LINKED_MAILBOX_LOGGER');

// SPEC-2/R-17, SPEC-2/DF-09: lúc khởi động kiểm mọi hộp thư liên kết trong cấu hình và báo mục không đạt qua log. Không bao giờ làm sập khởi động
// (việc từ chối là của lần gửi) và không chặn nó: kiểm chạy nền.
@Injectable()
export class LinkedMailboxStartup implements OnApplicationBootstrap {
  private readonly logger: Logger;

  constructor(
    @Inject(LinkedMailboxChecker) private readonly checker: LinkedMailboxChecker,
    @Optional() @Inject(LINKED_MAILBOX_LOGGER) logger?: Logger,
  ) {
    this.logger = logger ?? createLogger().child({ component: 'linked-mailbox' });
  }

  onApplicationBootstrap(): void {
    void this.run();
  }

  async run(): Promise<void> {
    for (const admin of this.checker.configuredAdmins()) {
      let reason: string | undefined;
      try {
        const result = await this.checker.check(admin);
        if (!result.ok) reason = result.reason;
      } catch {
        reason = 'check_failed';
      }
      if (reason !== undefined) this.logger.warn({ admin, reason }, 'Linked mailbox failed validation; announcements from this admin will be refused');
    }
  }
}
