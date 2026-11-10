"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProvisioningModule = void 0;
const common_1 = require("@nestjs/common");
const audit_module_1 = require("../audit/audit.module");
const config_module_1 = require("../common/config/config.module");
const db_module_1 = require("../db/db.module");
const directory_client_1 = require("../google/directory.client");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const gmail_client_1 = require("../google/gmail.client");
const address_lock_1 = require("./address-lock");
const deferred_workspace_preparer_1 = require("./deferred-workspace-preparer");
const directory_conflict_checker_1 = require("./directory-conflict.checker");
const hub_admin_service_1 = require("./hub-admin.service");
const hub_load_reader_1 = require("./hub-load.reader");
const hub_repository_1 = require("./hub.repository");
const hubs_controller_1 = require("./hubs.controller");
const provisioning_step_repository_1 = require("./provisioning-step.repository");
const ready_service_1 = require("./ready.service");
const slot_reservation_service_1 = require("./slot-reservation.service");
const step_executor_1 = require("./step-executor");
const calendar_step_1 = require("./steps/calendar.step");
const drive_folder_step_1 = require("./steps/drive-folder.step");
const group_step_1 = require("./steps/group.step");
const probe_inbound_step_1 = require("./steps/probe-inbound.step");
const probe_outbound_step_1 = require("./steps/probe-outbound.step");
const send_as_step_1 = require("./steps/send-as.step");
const steps_controller_1 = require("./steps.controller");
const workspace_preparer_port_1 = require("./workspace-preparer.port");
// DSN-1/CMP-04: hub và cấp phát. Client Google (DirectoryClient, GmailMailClient, GmailSendAsClient) do module Google toàn cục của AppModule cấp qua DI
// (PLAN-3/TK-51); module này không dựng client Google. Thiếu client thì provider dựng bằng factory là undefined và route cần nó trả 501.
// PLAN-3/TK-53: cấp AddressLock, SlotReservationService, ProvisioningStepRepository, PROBE_MAILBOX (mục đầu của google.probe_mailboxes, SPEC-2/R-07),
// ReadyService và StepExecutor. StepExecutor cần WORKSPACE_PREPARER cho calendar và drive_folder; PLAN-3/TK-54: WorkspacePreparerModule (toàn cục) cấp
// DeferredWorkspacePreparer (hoãn cho MVP, ghi done không gọi Google); không bao giờ mặc định InMemoryWorkspacePreparer.
let ProvisioningModule = class ProvisioningModule {
};
exports.ProvisioningModule = ProvisioningModule;
exports.ProvisioningModule = ProvisioningModule = __decorate([
    (0, common_1.Module)({
        imports: [db_module_1.DbModule, audit_module_1.AuditModule, deferred_workspace_preparer_1.WorkspacePreparerModule],
        controllers: [hubs_controller_1.HubsController, steps_controller_1.StepsController],
        providers: [
            hub_repository_1.HubRepository,
            hub_load_reader_1.HubLoadReader,
            hub_admin_service_1.HubAdminService,
            address_lock_1.AddressLock,
            slot_reservation_service_1.SlotReservationService,
            provisioning_step_repository_1.ProvisioningStepRepository,
            { provide: probe_inbound_step_1.PROBE_MAILBOX, inject: [config_module_1.CONFIG], useFactory: (config) => config.google.probe_mailboxes[0] },
            {
                provide: ready_service_1.ReadyService,
                inject: [db_module_1.PG_POOL, provisioning_step_repository_1.ProvisioningStepRepository, probe_inbound_step_1.PROBE_MAILBOX, { token: gmail_mail_client_1.GmailMailClient, optional: true }],
                useFactory: (pool, steps, probeMailbox, mail) => mail === undefined ? undefined : new ready_service_1.ReadyService(pool, steps, new probe_inbound_step_1.ProbeInboundStep(mail, probeMailbox), new probe_outbound_step_1.ProbeOutboundStep(mail, probeMailbox)),
            },
            {
                provide: step_executor_1.StepExecutor,
                inject: [
                    provisioning_step_repository_1.ProvisioningStepRepository,
                    { token: directory_client_1.DirectoryClient, optional: true },
                    { token: gmail_client_1.GmailSendAsClient, optional: true },
                    { token: workspace_preparer_port_1.WORKSPACE_PREPARER, optional: true },
                ],
                useFactory: (steps, directory, sendAs, preparer) => directory === undefined || sendAs === undefined || preparer === undefined
                    ? undefined
                    : new step_executor_1.StepExecutor(steps, [new group_step_1.GroupStep(directory, new directory_conflict_checker_1.DirectoryConflictChecker(directory)), new send_as_step_1.SendAsStep(sendAs), new calendar_step_1.CalendarStep(preparer), new drive_folder_step_1.DriveFolderStep(preparer)]),
            },
        ],
        exports: [hub_repository_1.HubRepository, hub_load_reader_1.HubLoadReader, address_lock_1.AddressLock, slot_reservation_service_1.SlotReservationService, provisioning_step_repository_1.ProvisioningStepRepository, ready_service_1.ReadyService, step_executor_1.StepExecutor, probe_inbound_step_1.PROBE_MAILBOX],
    })
], ProvisioningModule);
