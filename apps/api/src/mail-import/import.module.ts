import { type DynamicModule, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import { ImpersonationGate } from '../google/impersonation-gate';
import { ImportController } from './import.controller';
import { ImportDryRunService } from './import-dry-run.service';
import { ImportRunRepository } from './import-run.repository';

// DSN-1/CMP-08: chép hộp thư nhân viên. Người gọi truyền module Google dùng chung (GoogleModule.registerFromConfig()) để Nest chỉ dựng một bản.
@Module({})
export class ImportModule {
  static register(google: DynamicModule): DynamicModule {
    return {
      module: ImportModule,
      imports: [google],
      controllers: [ImportController],
      providers: [
        { provide: ImportRunRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new ImportRunRepository(pool) },
        {
          provide: ImportDryRunService,
          inject: [PG_POOL, ImportRunRepository, GmailMailClient, ImpersonationGate],
          useFactory: (pool: Pool, runs: ImportRunRepository, mail: GmailMailClient, gate: ImpersonationGate) => new ImportDryRunService(pool, runs, mail, gate),
        },
      ],
    };
  }
}
