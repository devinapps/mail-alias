"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AccountsModule = void 0;
const common_1 = require("@nestjs/common");
const audit_module_1 = require("../audit/audit.module");
const password_hasher_1 = require("../auth/password-hasher");
const password_policy_1 = require("../auth/password-policy");
const session_repository_1 = require("../auth/session.repository");
const config_module_1 = require("../common/config/config.module");
const db_module_1 = require("../db/db.module");
const directory_client_1 = require("../google/directory.client");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const gmail_client_1 = require("../google/gmail.client");
const read_back_1 = require("../google/read-back");
const address_lock_1 = require("../provisioning/address-lock");
const alias_resend_service_1 = require("../provisioning/alias-resend.service");
const alias_provisioning_service_1 = require("../provisioning/alias-provisioning.service");
const resource_lister_1 = require("../provisioning/cleanup/resource-lister");
const resource_remover_1 = require("../provisioning/cleanup/resource-remover");
const directory_conflict_checker_1 = require("../provisioning/directory-conflict.checker");
const hub_load_reader_1 = require("../provisioning/hub-load.reader");
const hub_repository_1 = require("../provisioning/hub.repository");
const provisioning_step_repository_1 = require("../provisioning/provisioning-step.repository");
const ready_service_1 = require("../provisioning/ready.service");
const slot_reservation_service_1 = require("../provisioning/slot-reservation.service");
const step_executor_1 = require("../provisioning/step-executor");
const calendar_step_1 = require("../provisioning/steps/calendar.step");
const drive_folder_step_1 = require("../provisioning/steps/drive-folder.step");
const group_step_1 = require("../provisioning/steps/group.step");
const probe_inbound_step_1 = require("../provisioning/steps/probe-inbound.step");
const probe_outbound_step_1 = require("../provisioning/steps/probe-outbound.step");
const send_as_step_1 = require("../provisioning/steps/send-as.step");
const workspace_preparer_port_1 = require("../provisioning/workspace-preparer.port");
const account_delete_service_1 = require("./account-delete.service");
const account_state_service_1 = require("./account-state.service");
const account_repository_1 = require("./account.repository");
const accounts_controller_1 = require("./accounts.controller");
const accounts_repository_1 = require("./accounts.repository");
const admin_login_service_1 = require("./admin-login.service");
const admins_controller_1 = require("./admins.controller");
const aliases_controller_1 = require("./aliases.controller");
const create_account_validator_1 = require("./create-account.validator");
const ports_1 = require("./ports");
// Kho tài khoản (DSN-1/CMP-15) và băm mật khẩu (DSN-1/RZ-03) cho các module đăng nhập và quản trị tài khoản, cùng danh sách tài khoản của admin (DSN-1/API-30).
// Tạo login admin (DSN-1/API-32) cần DirectoryConflictChecker (PLAN-3/TK-11): module nào có DirectoryClient thì cấp, chưa có thì route trả 501 (AdminLoginService).
// Tạo alias một thao tác (DSN-1/API-31, PLAN-3/TK-15): AliasProvisioningService dựng bằng factory từ client Google (DirectoryClient, GmailMailClient,
// GmailSendAsClient) và WorkspacePreparer. Thiếu bất kỳ cái nào thì factory trả undefined và route trả 501, không bao giờ bỏ qua một bước; hiện chưa có
// WorkspacePreparer gọi Google thật (lịch, thư mục) nên production vẫn 501 tới khi có (TK-26, TK-53 nối module Google). Hộp thư kiểm tra (PROBE_MAILBOX)
// là mục đầu của google.probe_mailboxes (SPEC-2/R-07).
// Xóa alias và login (DSN-1/API-37, PLAN-3/TK-53): AccountDeleteService dựng bằng factory khi có DirectoryClient và GmailMailClient/GmailSendAsClient, thiếu thì route trả 501.
// LINKED_ACCOUNT_DELETER mặc định là DirectoryClient.deleteUser và READ_BACK_CLOCK mặc định là đồng hồ hệ thống (module khác cấp thì dùng cái đó). STAGED_FILE_CLEANER (PLAN-4) chưa có hiện thực nên không được cấp:
// service nhận nó @Optional, khóa ngoại của staged_file vẫn chặn xóa nếu còn dòng.
// Kiểm đầu vào tạo tài khoản (DSN-1/RZ-23, DSN-1/API-31) dùng cổng chính sách mật khẩu là bản thật của PLAN-2. AuditModule cấp AuditService cho @AuditAction (DSN-1/RZ-44).
let AccountsModule = class AccountsModule {
};
exports.AccountsModule = AccountsModule;
exports.AccountsModule = AccountsModule = __decorate([
    (0, common_1.Module)({
        imports: [db_module_1.DbModule, audit_module_1.AuditModule],
        controllers: [accounts_controller_1.AccountsController, aliases_controller_1.AliasesController, admins_controller_1.AdminsController],
        providers: [
            account_repository_1.AccountRepository,
            accounts_repository_1.AccountListRepository,
            account_state_service_1.AccountStateService,
            admin_login_service_1.AdminLoginService,
            session_repository_1.SessionRepository,
            password_hasher_1.PasswordHasher,
            create_account_validator_1.CreateAccountValidator,
            { provide: ports_1.PASSWORD_POLICY_PORT, useValue: { validate: password_policy_1.validatePasswordPolicy } },
            {
                provide: account_delete_service_1.AccountDeleteService,
                inject: [
                    db_module_1.PG_POOL,
                    session_repository_1.SessionRepository,
                    { token: directory_client_1.DirectoryClient, optional: true },
                    { token: gmail_mail_client_1.GmailMailClient, optional: true },
                    { token: gmail_client_1.GmailSendAsClient, optional: true },
                    { token: resource_remover_1.LINKED_ACCOUNT_DELETER, optional: true },
                    { token: resource_remover_1.READ_BACK_CLOCK, optional: true },
                    { token: account_delete_service_1.STAGED_FILE_CLEANER, optional: true },
                ],
                useFactory: (pool, sessions, directory, mail, sendAs, linked, clock, staged) => {
                    if (directory === undefined || mail === undefined || sendAs === undefined)
                        return undefined;
                    // LINKED_ACCOUNT_DELETER mặc định là DirectoryClient.deleteUser; READ_BACK_CLOCK mặc định là đồng hồ hệ thống (ResourceRemover).
                    const deleter = linked ?? { deleteUser: (flow, userKey) => directory.deleteUser(flow, userKey) };
                    return new account_delete_service_1.AccountDeleteService(pool, new address_lock_1.AddressLock(pool), sessions, new resource_lister_1.ResourceLister(directory, mail), new resource_remover_1.ResourceRemover(directory, sendAs, deleter, clock), staged);
                },
            },
            {
                provide: alias_provisioning_service_1.AliasProvisioningService,
                inject: [
                    db_module_1.PG_POOL,
                    config_module_1.CONFIG,
                    password_hasher_1.PasswordHasher,
                    { token: directory_client_1.DirectoryClient, optional: true },
                    { token: gmail_mail_client_1.GmailMailClient, optional: true },
                    { token: gmail_client_1.GmailSendAsClient, optional: true },
                    { token: workspace_preparer_port_1.WORKSPACE_PREPARER, optional: true },
                    { token: resource_remover_1.READ_BACK_CLOCK, optional: true },
                ],
                useFactory: (pool, config, hasher, directory, mail, sendAs, preparer, clock) => {
                    if (directory === undefined || mail === undefined || sendAs === undefined || preparer === undefined)
                        return undefined;
                    const conflicts = new directory_conflict_checker_1.DirectoryConflictChecker(directory);
                    const stepRepository = new provisioning_step_repository_1.ProvisioningStepRepository(pool);
                    const hubs = new hub_repository_1.HubRepository(pool);
                    const probeMailbox = config.google.probe_mailboxes[0];
                    return new alias_provisioning_service_1.AliasProvisioningService({
                        pool,
                        addressLock: new address_lock_1.AddressLock(pool),
                        conflicts,
                        slots: new slot_reservation_service_1.SlotReservationService(pool, hubs, new hub_load_reader_1.HubLoadReader(directory)),
                        hubs,
                        hasher,
                        stepRepository,
                        executor: new step_executor_1.StepExecutor(stepRepository, [new group_step_1.GroupStep(directory, conflicts), new send_as_step_1.SendAsStep(sendAs), new calendar_step_1.CalendarStep(preparer), new drive_folder_step_1.DriveFolderStep(preparer)]),
                        ready: new ready_service_1.ReadyService(pool, stepRepository, new probe_inbound_step_1.ProbeInboundStep(mail, probeMailbox), new probe_outbound_step_1.ProbeOutboundStep(mail, probeMailbox)),
                        clock: clock ?? read_back_1.systemClock,
                    });
                },
            },
            // PLAN-3/TK-16, TK-53: gửi lại cấp phát (DSN-1/API-33), cùng điều kiện 501 với AliasProvisioningService (thiếu client Google hay WorkspacePreparer).
            {
                provide: alias_resend_service_1.AliasResendService,
                inject: [
                    db_module_1.PG_POOL,
                    { token: directory_client_1.DirectoryClient, optional: true },
                    { token: gmail_mail_client_1.GmailMailClient, optional: true },
                    { token: gmail_client_1.GmailSendAsClient, optional: true },
                    { token: workspace_preparer_port_1.WORKSPACE_PREPARER, optional: true },
                    { token: resource_remover_1.READ_BACK_CLOCK, optional: true },
                    config_module_1.CONFIG,
                ],
                useFactory: (pool, directory, mail, sendAs, preparer, clock, config) => {
                    if (directory === undefined || mail === undefined || sendAs === undefined || preparer === undefined)
                        return undefined;
                    const conflicts = new directory_conflict_checker_1.DirectoryConflictChecker(directory);
                    const stepRepository = new provisioning_step_repository_1.ProvisioningStepRepository(pool);
                    const hubs = new hub_repository_1.HubRepository(pool);
                    const probeMailbox = config.google.probe_mailboxes[0];
                    return new alias_resend_service_1.AliasResendService({
                        pool,
                        addressLock: new address_lock_1.AddressLock(pool),
                        conflicts,
                        slots: new slot_reservation_service_1.SlotReservationService(pool, hubs, new hub_load_reader_1.HubLoadReader(directory)),
                        hubs,
                        stepRepository,
                        executor: new step_executor_1.StepExecutor(stepRepository, [new group_step_1.GroupStep(directory, conflicts), new send_as_step_1.SendAsStep(sendAs), new calendar_step_1.CalendarStep(preparer), new drive_folder_step_1.DriveFolderStep(preparer)]),
                        ready: new ready_service_1.ReadyService(pool, stepRepository, new probe_inbound_step_1.ProbeInboundStep(mail, probeMailbox), new probe_outbound_step_1.ProbeOutboundStep(mail, probeMailbox)),
                        clock: clock ?? read_back_1.systemClock,
                    });
                },
            },
        ],
        exports: [account_repository_1.AccountRepository, password_hasher_1.PasswordHasher],
    })
], AccountsModule);
