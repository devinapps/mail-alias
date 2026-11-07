import { type DynamicModule, Module, type Type } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { DirectoryClient } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GoogleAuthService } from '../google/google-auth.service';
import { ImpersonationGate } from '../google/impersonation-gate';
import { AddressLock } from '../provisioning/address-lock';
import { ImportController } from './import.controller';
import { ImportCopyService } from './import-copy.service';
import { ImportDryRunService } from './import-dry-run.service';
import { ImportRunRepository } from './import-run.repository';
import { ReturnController } from './return.controller';
import { ReturnStepsService } from './return-steps.service';
import { ReturnToMailboxService } from './return-to-mailbox.service';

// DSN-1/CMP-08: chép hộp thư nhân viên. Người gọi truyền module Google dùng chung (GoogleModule.registerFromConfig()) để Nest chỉ dựng một bản.
// PLAN-3/TK-59: AppModule nối module này (API-86, API-87) và nó là toàn cục để ProvisioningModule nhận ImportCopyService cho chuyển đổi (DSN-1/RZ-39)
// mà không import ngược module có tham số Google. Thiếu client Google (test thay Google bằng bản giả không cấp đủ) thì provider là undefined và route trả 501.
type Factory<T> = (...args: never[]) => T;
const unlessMissing =
  <T>(build: Factory<T>) =>
  (...args: unknown[]): T | undefined =>
    args.some((arg) => arg === undefined) ? undefined : (build as (...values: unknown[]) => T)(...args);
const optional = (token: unknown) => ({ token: token as never, optional: true });

@Module({})
export class ImportModule {
  // `importRoute: false`: không đăng ký ImportController (API-82); AppModule chỉ nối trở lại hộp thư thật (API-86, API-87) và ImportCopyService (PLAN-3/TK-59).
  static register(google: DynamicModule | Type<unknown>, options: { importRoute?: boolean } = {}): DynamicModule {
    return {
      module: ImportModule,
      global: true,
      imports: [google],
      exports: [ImportCopyService],
      controllers: options.importRoute === false ? [ReturnController] : [ImportController, ReturnController],
      providers: [
        { provide: ImportRunRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new ImportRunRepository(pool) },
        {
          provide: ImportDryRunService,
          inject: [PG_POOL, ImportRunRepository, optional(GmailMailClient), optional(ImpersonationGate)],
          useFactory: unlessMissing((pool: Pool, runs: ImportRunRepository, mail: GmailMailClient, gate: ImpersonationGate) => new ImportDryRunService(pool, runs, mail, gate)),
        },
        // DSN-1/RZ-39, RZ-70, RZ-71: chép mail của chuyển đổi (ConvertToAliasService của ProvisioningModule).
        {
          provide: ImportCopyService,
          inject: [PG_POOL, ImportRunRepository, optional(GmailMailClient), optional(ImpersonationGate), optional(GoogleAuthService)],
          useFactory: unlessMissing(
            (pool: Pool, runs: ImportRunRepository, mail: GmailMailClient, gate: ImpersonationGate, auth: GoogleAuthService) => new ImportCopyService(pool, runs, mail, gate, auth),
          ),
        },
        // DSN-1/API-86, DSN-1/API-87, DSN-1/RZ-76: alias trở lại hộp thư thật, chép và thứ tự bước.
        // PLAN-4/TK-63, SPEC-3/R-32: DirectoryClient.insertUser là cổng tạo tài khoản mới khi tài khoản cũ đã xóa.
        {
          provide: ReturnStepsService,
          inject: [PG_POOL, optional(DirectoryClient)],
          useFactory: unlessMissing((pool: Pool, directory: DirectoryClient) => new ReturnStepsService(pool, directory, directory)),
        },
        {
          provide: ReturnToMailboxService,
          inject: [PG_POOL, optional(GmailMailClient), optional(DirectoryClient), optional(ImpersonationGate), optional(ReturnStepsService)],
          useFactory: unlessMissing(
            (pool: Pool, mail: GmailMailClient, directory: DirectoryClient, gate: ImpersonationGate, steps: ReturnStepsService) =>
              new ReturnToMailboxService(pool, mail, directory, gate, new AddressLock(pool), { steps }),
          ),
        },
      ],
    };
  }
}
