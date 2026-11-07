import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { AlertSender } from '../alerts/alert-sender';
import { AuditModule } from '../audit/audit.module';
import { PasswordHasher } from '../auth/password-hasher';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { DbModule, PG_POOL } from '../db/db.module';
import { DirectoryClient } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GmailSendAsClient } from '../google/gmail.client';
import { AddressLock } from './address-lock';
import type { ReadBackClock } from '../google/read-back';
import { READ_BACK_CLOCK } from './cleanup/resource-remover';
import { AdminJobRepository } from './admin-job.repository';
import { ImportCopyService } from '../mail-import/import-copy.service';
import { ConversionsController } from './convert/conversions.controller';
import { ConvertToAliasService, NO_CALENDAR_FILE_COPY } from './convert/convert-to-alias.service';
import { JobsController } from './jobs.controller';
import { MovesController } from './move/moves.controller';
import { RetireController } from './retire/retire.controller';
import { UpgradeController } from './upgrade/upgrade.controller';
import { UpgradeService } from './upgrade/upgrade.service';
import { WorkspacePreparerModule } from './deferred-workspace-preparer';
import { DirectoryConflictChecker } from './directory-conflict.checker';
import { HubAdminService } from './hub-admin.service';
import { HubLoadReader } from './hub-load.reader';
import { HubRepository } from './hub.repository';
import { HubsController } from './hubs.controller';
import { ProvisioningStepRepository } from './provisioning-step.repository';
import { ReadyService } from './ready.service';
import { SlotReservationService } from './slot-reservation.service';
import { StepExecutor } from './step-executor';
import { CalendarStep } from './steps/calendar.step';
import { DriveFolderStep } from './steps/drive-folder.step';
import { GroupStep } from './steps/group.step';
import { PROBE_MAILBOX, ProbeInboundStep } from './steps/probe-inbound.step';
import { ProbeOutboundStep } from './steps/probe-outbound.step';
import { SendAsStep } from './steps/send-as.step';
import { StepsController } from './steps.controller';
import { WORKSPACE_PREPARER, type WorkspacePreparer } from './workspace-preparer.port';

// DSN-1/CMP-04: hub và cấp phát. Client Google (DirectoryClient, GmailMailClient, GmailSendAsClient) do module Google toàn cục của AppModule cấp qua DI
// (PLAN-3/TK-51); module này không dựng client Google. Thiếu client thì provider dựng bằng factory là undefined và route cần nó trả 501.
// PLAN-3/TK-53: cấp AddressLock, SlotReservationService, ProvisioningStepRepository, PROBE_MAILBOX (mục đầu của google.probe_mailboxes, SPEC-2/R-07),
// ReadyService và StepExecutor. StepExecutor cần WORKSPACE_PREPARER cho calendar và drive_folder; PLAN-3/TK-54: WorkspacePreparerModule (toàn cục) cấp
// DeferredWorkspacePreparer (hoãn cho MVP, ghi done không gọi Google); không bao giờ mặc định InMemoryWorkspacePreparer.
// PLAN-3/TK-56 (SRC-64#L19): cấp AdminJobRepository và UpgradeService; chuyển hub, retire và convert chỉ đăng ký controller, không cấp service
// và COPY_PORT nên trả 501 cho tới khi PLAN-4 có bộ chép thật (bản chép giả báo đã chép mà không chép gì).
// PLAN-3/TK-59 (SRC-71#L19, DSN-1/RZ-39): cấp ConvertToAliasService, chỉ chép mail qua ImportCopyService (ImportModule toàn cục của AppModule) và
// NO_CALENDAR_FILE_COPY thay CopyPort; chuyển hub và retire vẫn không cấp service nên trả 501 (SPEC-2/R-18, SPEC-2/AC-169).
@Module({
  imports: [DbModule, AuditModule, WorkspacePreparerModule],
  controllers: [HubsController, StepsController, JobsController, UpgradeController, MovesController, RetireController, ConversionsController],
  providers: [
    HubRepository,
    HubLoadReader,
    HubAdminService,
    AddressLock,
    SlotReservationService,
    ProvisioningStepRepository,
    { provide: PROBE_MAILBOX, inject: [CONFIG], useFactory: (config: AppConfig) => config.google.probe_mailboxes[0]! },
    {
      provide: ReadyService,
      inject: [PG_POOL, ProvisioningStepRepository, PROBE_MAILBOX, { token: GmailMailClient, optional: true }],
      useFactory: (pool: Pool, steps: ProvisioningStepRepository, probeMailbox: string, mail?: GmailMailClient): ReadyService | undefined =>
        mail === undefined ? undefined : new ReadyService(pool, steps, new ProbeInboundStep(mail, probeMailbox), new ProbeOutboundStep(mail, probeMailbox)),
    },
    {
      provide: StepExecutor,
      inject: [
        ProvisioningStepRepository,
        { token: DirectoryClient, optional: true },
        { token: GmailSendAsClient, optional: true },
        { token: WORKSPACE_PREPARER, optional: true },
      ],
      useFactory: (steps: ProvisioningStepRepository, directory?: DirectoryClient, sendAs?: GmailSendAsClient, preparer?: WorkspacePreparer): StepExecutor | undefined =>
        directory === undefined || sendAs === undefined || preparer === undefined
          ? undefined
          : new StepExecutor(steps, [new GroupStep(directory, new DirectoryConflictChecker(directory)), new SendAsStep(sendAs), new CalendarStep(preparer), new DriveFolderStep(preparer)]),
    },
    { provide: AdminJobRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new AdminJobRepository(pool) },
    {
      provide: UpgradeService,
      inject: [
        PG_POOL,
        AddressLock,
        AdminJobRepository,
        PROBE_MAILBOX,
        { token: DirectoryClient, optional: true },
        { token: GmailMailClient, optional: true },
        { token: GmailSendAsClient, optional: true },
        { token: READ_BACK_CLOCK, optional: true },
      ],
      useFactory: (
        pool: Pool,
        addressLock: AddressLock,
        jobs: AdminJobRepository,
        probeMailbox: string,
        directory?: DirectoryClient,
        mail?: GmailMailClient,
        sendAs?: GmailSendAsClient,
        clock?: ReadBackClock,
      ): UpgradeService | undefined =>
        directory === undefined || mail === undefined || sendAs === undefined
          ? undefined
          : new UpgradeService({
              pool,
              addressLock,
              directory,
              mail,
              group: new GroupStep(directory, new DirectoryConflictChecker(directory)),
              sendAs: new SendAsStep(sendAs),
              inbound: new ProbeInboundStep(mail, probeMailbox),
              jobs,
              ...(clock === undefined ? {} : { clock }),
            }),
    },
    // SPEC-2/R-18, DSN-1/RZ-39: thiếu client Google hay ImportCopyService thì không cấp, route trả 501.
    {
      provide: ConvertToAliasService,
      inject: [
        PG_POOL,
        CONFIG,
        AddressLock,
        SlotReservationService,
        HubRepository,
        HubLoadReader,
        PROBE_MAILBOX,
        { token: DirectoryClient, optional: true },
        { token: GmailMailClient, optional: true },
        { token: GmailSendAsClient, optional: true },
        { token: ReadyService, optional: true },
        { token: ImportCopyService, optional: true },
        { token: AlertSender, optional: true },
        { token: READ_BACK_CLOCK, optional: true },
      ],
      useFactory: (
        pool: Pool,
        config: AppConfig,
        addressLock: AddressLock,
        slots: SlotReservationService,
        hubs: HubRepository,
        loads: HubLoadReader,
        probeMailbox: string,
        directory?: DirectoryClient,
        mail?: GmailMailClient,
        sendAs?: GmailSendAsClient,
        ready?: ReadyService,
        mailCopy?: ImportCopyService,
        alerts?: AlertSender,
        clock?: ReadBackClock,
      ): ConvertToAliasService | undefined =>
        directory === undefined || mail === undefined || sendAs === undefined || ready === undefined || mailCopy === undefined
          ? undefined
          : new ConvertToAliasService({
              pool,
              addressLock,
              slots,
              hubs,
              loads,
              hasher: new PasswordHasher(),
              directory,
              group: new GroupStep(directory, new DirectoryConflictChecker(directory)),
              sendAs: new SendAsStep(sendAs),
              ready,
              copy: NO_CALENDAR_FILE_COPY,
              mailCopy,
              probes: { mail, mailbox: probeMailbox },
              ...(alerts === undefined ? {} : { alerts }),
              ...(clock === undefined ? {} : { clock }),
              timeZone: config.company.timezone,
            }),
    },
  ],
  exports: [HubRepository, HubLoadReader, AddressLock, SlotReservationService, ProvisioningStepRepository, ReadyService, StepExecutor, PROBE_MAILBOX],
})
export class ProvisioningModule {}
