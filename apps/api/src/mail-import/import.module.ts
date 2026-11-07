import { type DynamicModule, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { DirectoryClient } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { ImpersonationGate } from '../google/impersonation-gate';
import { AddressLock } from '../provisioning/address-lock';
import { ImportController } from './import.controller';
import { ImportDryRunService } from './import-dry-run.service';
import { ImportRunRepository } from './import-run.repository';
import { ReturnController } from './return.controller';
import { ReturnStepsService } from './return-steps.service';
import { ReturnToMailboxService } from './return-to-mailbox.service';

// DSN-1/CMP-08: chép hộp thư nhân viên. Người gọi truyền module Google dùng chung (GoogleModule.registerFromConfig()) để Nest chỉ dựng một bản.
@Module({})
export class ImportModule {
  static register(google: DynamicModule): DynamicModule {
    return {
      module: ImportModule,
      imports: [google],
      controllers: [ImportController, ReturnController],
      providers: [
        { provide: ImportRunRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new ImportRunRepository(pool) },
        {
          provide: ImportDryRunService,
          inject: [PG_POOL, ImportRunRepository, GmailMailClient, ImpersonationGate],
          useFactory: (pool: Pool, runs: ImportRunRepository, mail: GmailMailClient, gate: ImpersonationGate) => new ImportDryRunService(pool, runs, mail, gate),
        },
        // DSN-1/API-86, DSN-1/API-87, DSN-1/RZ-76: alias trở lại hộp thư thật, chép và thứ tự bước.
        // DirectoryClient chưa có users.insert (google/ ngoài Files của PLAN-4/TK-56): chưa nối cổng tạo tài khoản, nên tài khoản cũ đã xóa thì 501
        // trước mọi lệnh ghi Google.
        {
          provide: ReturnStepsService,
          inject: [PG_POOL, DirectoryClient],
          useFactory: (pool: Pool, directory: DirectoryClient) => new ReturnStepsService(pool, directory, undefined),
        },
        {
          provide: ReturnToMailboxService,
          inject: [PG_POOL, GmailMailClient, DirectoryClient, ImpersonationGate, ReturnStepsService],
          useFactory: (pool: Pool, mail: GmailMailClient, directory: DirectoryClient, gate: ImpersonationGate, steps: ReturnStepsService) =>
            new ReturnToMailboxService(pool, mail, directory, gate, new AddressLock(pool), { steps }),
        },
      ],
    };
  }
}
