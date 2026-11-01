import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { AuditModule } from '../audit/audit.module';
import { PasswordHasher } from '../auth/password-hasher';
import { validatePasswordPolicy } from '../auth/password-policy';
import { SessionRepository } from '../auth/session.repository';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { DbModule, PG_POOL } from '../db/db.module';
import { DirectoryClient } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GmailSendAsClient } from '../google/gmail.client';
import { systemClock, type ReadBackClock } from '../google/read-back';
import { AddressLock } from '../provisioning/address-lock';
import { AliasResendService } from '../provisioning/alias-resend.service';
import { AliasProvisioningService } from '../provisioning/alias-provisioning.service';
import { ResourceLister } from '../provisioning/cleanup/resource-lister';
import { LINKED_ACCOUNT_DELETER, READ_BACK_CLOCK, ResourceRemover, type LinkedAccountDeleter } from '../provisioning/cleanup/resource-remover';
import { DirectoryConflictChecker } from '../provisioning/directory-conflict.checker';
import { HubLoadReader } from '../provisioning/hub-load.reader';
import { HubRepository } from '../provisioning/hub.repository';
import { ProvisioningStepRepository } from '../provisioning/provisioning-step.repository';
import { ReadyService } from '../provisioning/ready.service';
import { SlotReservationService } from '../provisioning/slot-reservation.service';
import { StepExecutor } from '../provisioning/step-executor';
import { CalendarStep } from '../provisioning/steps/calendar.step';
import { DriveFolderStep } from '../provisioning/steps/drive-folder.step';
import { GroupStep } from '../provisioning/steps/group.step';
import { ProbeInboundStep } from '../provisioning/steps/probe-inbound.step';
import { ProbeOutboundStep } from '../provisioning/steps/probe-outbound.step';
import { SendAsStep } from '../provisioning/steps/send-as.step';
import { WORKSPACE_PREPARER, type WorkspacePreparer } from '../provisioning/workspace-preparer.port';
import { AccountDeleteService, STAGED_FILE_CLEANER, type StagedFileCleaner } from './account-delete.service';
import { AccountStateService } from './account-state.service';
import { AccountRepository } from './account.repository';
import { AccountsController } from './accounts.controller';
import { AccountListRepository } from './accounts.repository';
import { AdminLoginService } from './admin-login.service';
import { AdminsController } from './admins.controller';
import { AliasesController } from './aliases.controller';
import { CreateAccountValidator } from './create-account.validator';
import { PASSWORD_POLICY_PORT } from './ports';

// Kho tài khoản (DSN-1/CMP-15) và băm mật khẩu (DSN-1/RZ-03) cho các module đăng nhập và quản trị tài khoản, cùng danh sách tài khoản của admin (DSN-1/API-30).
// Tạo login admin (DSN-1/API-32) cần DirectoryConflictChecker (PLAN-3/TK-11): module nào có DirectoryClient thì cấp, chưa có thì route trả 501 (AdminLoginService).
// Tạo alias một thao tác (DSN-1/API-31, PLAN-3/TK-15): AliasProvisioningService dựng bằng factory từ client Google (DirectoryClient, GmailMailClient,
// GmailSendAsClient) và WorkspacePreparer. Thiếu bất kỳ cái nào thì factory trả undefined và route trả 501, không bao giờ bỏ qua một bước; hiện chưa có
// WorkspacePreparer gọi Google thật (lịch, thư mục) nên production vẫn 501 tới khi có (TK-26, TK-53 nối module Google). Hộp thư kiểm tra (PROBE_MAILBOX)
// là mục đầu của google.probe_mailboxes (SPEC-2/R-07).
// Xóa alias và login (DSN-1/API-37, PLAN-3/TK-53): AccountDeleteService dựng bằng factory khi có DirectoryClient và GmailMailClient/GmailSendAsClient, thiếu thì route trả 501.
// LINKED_ACCOUNT_DELETER là DirectoryClient.deleteUser; READ_BACK_CLOCK là đồng hồ hệ thống. STAGED_FILE_CLEANER (PLAN-4) chưa có hiện thực nên không được cấp:
// service nhận nó @Optional, khóa ngoại của staged_file vẫn chặn xóa nếu còn dòng.
// Kiểm đầu vào tạo tài khoản (DSN-1/RZ-23, DSN-1/API-31) dùng cổng chính sách mật khẩu là bản thật của PLAN-2. AuditModule cấp AuditService cho @AuditAction (DSN-1/RZ-44).
@Module({
  imports: [DbModule, AuditModule],
  controllers: [AccountsController, AliasesController, AdminsController],
  providers: [
    AccountRepository,
    AccountListRepository,
    AccountStateService,
    AdminLoginService,
    SessionRepository,
    PasswordHasher,
    CreateAccountValidator,
    { provide: PASSWORD_POLICY_PORT, useValue: { validate: validatePasswordPolicy } },
    { provide: READ_BACK_CLOCK, useValue: systemClock },
    {
      provide: LINKED_ACCOUNT_DELETER,
      inject: [{ token: DirectoryClient, optional: true }],
      useFactory: (directory?: DirectoryClient): LinkedAccountDeleter | undefined =>
        directory === undefined ? undefined : { deleteUser: (flow, userKey) => directory.deleteUser(flow, userKey) },
    },
    {
      provide: AccountDeleteService,
      inject: [
        PG_POOL,
        SessionRepository,
        { token: DirectoryClient, optional: true },
        { token: GmailMailClient, optional: true },
        { token: GmailSendAsClient, optional: true },
        { token: LINKED_ACCOUNT_DELETER, optional: true },
        READ_BACK_CLOCK,
        { token: STAGED_FILE_CLEANER, optional: true },
      ],
      useFactory: (
        pool: Pool,
        sessions: SessionRepository,
        directory?: DirectoryClient,
        mail?: GmailMailClient,
        sendAs?: GmailSendAsClient,
        linked?: LinkedAccountDeleter,
        clock?: ReadBackClock,
        staged?: StagedFileCleaner,
      ): AccountDeleteService | undefined => {
        if (directory === undefined || mail === undefined || sendAs === undefined || linked === undefined) return undefined;
        return new AccountDeleteService(pool, new AddressLock(pool), sessions, new ResourceLister(directory, mail), new ResourceRemover(directory, sendAs, linked, clock), staged);
      },
    },
    {
      provide: AliasProvisioningService,
      inject: [
        PG_POOL,
        CONFIG,
        PasswordHasher,
        { token: DirectoryClient, optional: true },
        { token: GmailMailClient, optional: true },
        { token: GmailSendAsClient, optional: true },
        { token: WORKSPACE_PREPARER, optional: true },
        { token: READ_BACK_CLOCK, optional: true },
      ],
      useFactory: (
        pool: Pool,
        config: AppConfig,
        hasher: PasswordHasher,
        directory?: DirectoryClient,
        mail?: GmailMailClient,
        sendAs?: GmailSendAsClient,
        preparer?: WorkspacePreparer,
        clock?: ReadBackClock,
      ): AliasProvisioningService | undefined => {
        if (directory === undefined || mail === undefined || sendAs === undefined || preparer === undefined) return undefined;
        const conflicts = new DirectoryConflictChecker(directory);
        const stepRepository = new ProvisioningStepRepository(pool);
        const hubs = new HubRepository(pool);
        const probeMailbox = config.google.probe_mailboxes[0]!;
        return new AliasProvisioningService({
          pool,
          addressLock: new AddressLock(pool),
          conflicts,
          slots: new SlotReservationService(pool, hubs, new HubLoadReader(directory)),
          hubs,
          hasher,
          stepRepository,
          executor: new StepExecutor(stepRepository, [new GroupStep(directory, conflicts), new SendAsStep(sendAs), new CalendarStep(preparer), new DriveFolderStep(preparer)]),
          ready: new ReadyService(pool, stepRepository, new ProbeInboundStep(mail, probeMailbox), new ProbeOutboundStep(mail, probeMailbox)),
          clock: clock ?? systemClock,
        });
      },
    },
    // PLAN-3/TK-16, TK-53: gửi lại cấp phát (DSN-1/API-33), cùng điều kiện 501 với AliasProvisioningService (thiếu client Google hay WorkspacePreparer).
    {
      provide: AliasResendService,
      inject: [
        PG_POOL,
        { token: DirectoryClient, optional: true },
        { token: GmailMailClient, optional: true },
        { token: GmailSendAsClient, optional: true },
        { token: WORKSPACE_PREPARER, optional: true },
        { token: READ_BACK_CLOCK, optional: true },
        CONFIG,
      ],
      useFactory: (
        pool: Pool,
        directory?: DirectoryClient,
        mail?: GmailMailClient,
        sendAs?: GmailSendAsClient,
        preparer?: WorkspacePreparer,
        clock?: ReadBackClock,
        config?: AppConfig,
      ): AliasResendService | undefined => {
        if (directory === undefined || mail === undefined || sendAs === undefined || preparer === undefined) return undefined;
        const conflicts = new DirectoryConflictChecker(directory);
        const stepRepository = new ProvisioningStepRepository(pool);
        const hubs = new HubRepository(pool);
        const probeMailbox = config!.google.probe_mailboxes[0]!;
        return new AliasResendService({
          pool,
          addressLock: new AddressLock(pool),
          conflicts,
          slots: new SlotReservationService(pool, hubs, new HubLoadReader(directory)),
          hubs,
          stepRepository,
          executor: new StepExecutor(stepRepository, [new GroupStep(directory, conflicts), new SendAsStep(sendAs), new CalendarStep(preparer), new DriveFolderStep(preparer)]),
          ready: new ReadyService(pool, stepRepository, new ProbeInboundStep(mail, probeMailbox), new ProbeOutboundStep(mail, probeMailbox)),
          clock: clock ?? systemClock,
        });
      },
    },
  ],
  exports: [AccountRepository, PasswordHasher],
})
export class AccountsModule {}
