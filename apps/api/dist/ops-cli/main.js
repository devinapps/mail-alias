"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EXIT_USAGE = exports.EXIT_FAILURE = exports.EXIT_OK = void 0;
exports.printUsage = printUsage;
exports.runOpsCli = runOpsCli;
exports.createCliLogger = createCliLogger;
exports.legacyAccountSource = legacyAccountSource;
exports.legacyOldAppReader = legacyOldAppReader;
exports.migrateGoogle = migrateGoogle;
exports.defaultCommands = defaultCommands;
// Điểm vào của mọi lệnh vận hành (DSN-1/CMP-18). Cách gọi cố định, trên bản biên dịch CommonJS:
//   node dist/ops-cli/main.js <lệnh> [tham số]
// Điểm vào chỉ chạy khi tệp này là module chính của tiến trình (require.main === module). Nạp theo cách khác
// (ESM, hay qua `node --import`) thì báo lỗi và exit 1 thay vì thoát 0 im lặng.
require("reflect-metadata");
const config_loader_1 = require("../common/config/config.loader");
const logger_1 = require("../common/logging/logger");
const pool_1 = require("../db/pool");
const directory_client_1 = require("../google/directory.client");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_auth_service_1 = require("../google/google-auth.service");
const google_runtime_1 = require("../google/google-runtime");
const impersonation_gate_1 = require("../google/impersonation-gate");
const read_back_1 = require("../google/read-back");
const token_provider_1 = require("../google/token-provider");
const address_lock_1 = require("../provisioning/address-lock");
const hub_load_reader_1 = require("../provisioning/hub-load.reader");
const hub_repository_1 = require("../provisioning/hub.repository");
const ready_service_1 = require("../provisioning/ready.service");
const provisioning_step_repository_1 = require("../provisioning/provisioning-step.repository");
const slot_reservation_service_1 = require("../provisioning/slot-reservation.service");
const probe_inbound_step_1 = require("../provisioning/steps/probe-inbound.step");
const probe_outbound_step_1 = require("../provisioning/steps/probe-outbound.step");
const alert_test_command_1 = require("./alert-test.command");
const dynamodb_account_source_1 = require("./legacy/dynamodb-account-source");
const dynamodb_scanner_1 = require("./legacy/dynamodb-scanner");
const hash_format_report_1 = require("./legacy/hash-format-report");
const migrate_accounts_command_1 = require("./migrate-accounts.command");
const migrate_command_1 = require("./migrate/migrate.command");
const old_app_reader_1 = require("./migrate/old-app.reader");
const pipeline_alert_command_1 = require("./pipeline-alert.command");
const release_lock_repository_1 = require("./release/release-lock.repository");
const release_repository_1 = require("./release/release.repository");
const release_state_command_1 = require("./release/release-state.command");
exports.EXIT_OK = 0;
exports.EXIT_FAILURE = 1;
exports.EXIT_USAGE = 2;
function printUsage(commands, io) {
    io.err('Usage: ops-cli <lệnh> [tham số]');
    for (const command of commands)
        io.err(`  ${command.usage}`);
}
// Lệnh không biết hoặc thiếu lệnh: in usage và thoát khác 0, không chạy gì.
async function runOpsCli(argv, commands, io) {
    const [name, ...args] = argv;
    const command = commands.find((candidate) => candidate.name === name);
    if (!command) {
        printUsage(commands, io);
        return exports.EXIT_USAGE;
    }
    return command.run(args, io);
}
// Log của CLI ra stderr: stdout dành cho kết quả của lệnh.
function createCliLogger(stream = process.stderr) {
    return (0, logger_1.createLogger)({ stream }).child({ component: 'ops-cli' });
}
function loadConfigOrThrow(file) {
    try {
        return (0, config_loader_1.loadConfig)(file);
    }
    catch (error) {
        // ConfigError chỉ mang tên khóa; lỗi đọc tệp thì không mang gì (đường dẫn và lý do hệ thống không vào log).
        throw new alert_test_command_1.AlertTestSetupError('config_invalid', error instanceof config_loader_1.ConfigError ? error.keys : []);
    }
}
// DSN-1/DEC-17: DynamoDB của app cũ, chỉ đọc. LEGACY_AWS_REGION bắt buộc (thiếu thì lệnh thoát 1, fail-closed); thông tin xác thực theo
// chuỗi mặc định của AWS SDK (quyền đọc do owner cấp). LEGACY_DYNAMODB_ENDPOINT chỉ để trỏ vào DynamoDB Local khi thử.
function legacyAccountSource(env) {
    return {
        list: () => {
            if (!env.LEGACY_AWS_REGION)
                throw new Error('LEGACY_AWS_REGION missing');
            const credentials = env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY } : undefined;
            const scanner = (0, dynamodb_scanner_1.createDynamoScanner)({ region: env.LEGACY_AWS_REGION, endpoint: env.LEGACY_DYNAMODB_ENDPOINT || undefined, credentials });
            return new dynamodb_account_source_1.DynamoAccountSource(scanner, env.LEGACY_ALIASES_TABLE || 'alias-mail-aliases').list();
        },
    };
}
// Cùng nguồn và cùng điều kiện với legacyAccountSource (DSN-1/DEC-17).
function legacyOldAppReader(env) {
    return {
        read: () => {
            if (!env.LEGACY_AWS_REGION)
                throw new Error('LEGACY_AWS_REGION missing');
            const credentials = env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY } : undefined;
            const scanner = (0, dynamodb_scanner_1.createDynamoScanner)({ region: env.LEGACY_AWS_REGION, endpoint: env.LEGACY_DYNAMODB_ENDPOINT || undefined, credentials });
            return new old_app_reader_1.DynamoOldAppReader(scanner, env.LEGACY_ALIASES_TABLE || 'alias-mail-aliases').read();
        },
    };
}
// PLAN-3/TK-53, DSN-1/DEC-11: Google cho `migrate --apply`, dựng từ cấu hình môi trường (CONFIG_FILE) và pool của lệnh, cùng cách của GoogleModule.registerFromConfig
// (WIF của role IAM, hub đọc từ bảng hub). Không dùng NestJS: lệnh chỉ cần cổng giữ chỗ, khóa địa chỉ và kiểm ready.
function migrateGoogle(env, pool, logger) {
    if (!env.CONFIG_FILE)
        throw new Error('CONFIG_FILE missing');
    const config = (0, config_loader_1.loadConfig)(env.CONFIG_FILE);
    const options = (0, google_runtime_1.googleOptionsFromConfig)(config, pool);
    const auth = new google_auth_service_1.GoogleAuthService(new impersonation_gate_1.ImpersonationGate({
        logger,
        hubAddresses: options.hubAddresses,
        directoryAdmin: options.directoryAdmin,
        probeMailboxes: options.probeMailboxes,
        linkedMailboxes: options.linkedMailboxes,
    }), new token_provider_1.TokenProvider({ serviceAccount: options.serviceAccount, federatedToken: options.federatedToken, logger }));
    const directory = new directory_client_1.DirectoryClient(auth, { directoryAdmin: options.directoryAdmin });
    const mail = new gmail_mail_client_1.GmailMailClient(auth);
    const probeMailbox = config.google.probe_mailboxes[0];
    return {
        lock: new address_lock_1.AddressLock(pool),
        slots: new slot_reservation_service_1.SlotReservationService(pool, new hub_repository_1.HubRepository(pool), new hub_load_reader_1.HubLoadReader(directory)),
        ready: new ready_service_1.ReadyService(pool, new provisioning_step_repository_1.ProvisioningStepRepository(pool), new probe_inbound_step_1.ProbeInboundStep(mail, probeMailbox), new probe_outbound_step_1.ProbeOutboundStep(mail, probeMailbox)),
        clock: read_back_1.systemClock,
    };
}
// Cấu hình môi trường lấy từ tệp CONFIG_FILE (DSN-1/DM-37). `settings` là region và địa chỉ gửi của SES: khóa cấu hình
// cho hai giá trị này chưa được owner chốt (PLAN-1), nên chưa có nguồn thật; thiếu thì lệnh thoát 1 (fail-closed).
function defaultCommands(env, settings = undefined, logger = createCliLogger()) {
    // Chung cho alert-test và pipeline-alert: cùng nguồn cấu hình và cùng mã lý do khi không dựng được bộ gửi.
    const createSender = () => {
        if (!env.CONFIG_FILE)
            throw new alert_test_command_1.AlertTestSetupError('config_file_missing');
        const config = loadConfigOrThrow(env.CONFIG_FILE);
        if (!settings)
            throw new alert_test_command_1.AlertTestSetupError('sender_settings_missing');
        return (0, alert_test_command_1.buildSesAlertSender)(config, settings, logger);
    };
    // Pool do `open()` của lệnh migrate tạo; `google()` chạy sau `open()` nên dùng lại đúng pool đó.
    let migratePool;
    return [
        (0, alert_test_command_1.createAlertTestCommand)({ logger, createSender }),
        // DSN-1/API-98: job `alert` của workflow release gọi qua ssm-run.sh; dựng bộ gửi chỉ sau khi cú pháp hợp lệ.
        (0, pipeline_alert_command_1.createPipelineAlertCommand)({ logger, createSender }),
        // DSN-1/API-97: DATABASE_URL (chuỗi kết nối) đọc từ môi trường; thiếu thì lệnh thoát 1 (fail-closed).
        (0, release_state_command_1.createReleaseStateCommand)({
            logger,
            open: () => {
                const pool = (0, pool_1.createPoolFromEnv)(env, { logger });
                return {
                    store: new release_repository_1.PostgresReleaseRepository(pool, logger),
                    locks: new release_lock_repository_1.PostgresReleaseLockRepository(pool, logger),
                    close: () => pool.end(),
                };
            },
            // DSN-1/DM-45: release.lock_stale_after không có mặc định; thiếu CONFIG_FILE hay khóa thì ném, lệnh `begin` exit 1.
            lockStaleAfterSeconds: () => {
                if (!env.CONFIG_FILE)
                    throw new Error('CONFIG_FILE missing');
                return (0, config_loader_1.loadConfig)(env.CONFIG_FILE).release.lock_stale_after;
            },
        }),
        // SPEC-1/ASM-01: thống kê định dạng băm thật trước khi chuyển.
        (0, hash_format_report_1.createHashFormatReportCommand)({ source: legacyAccountSource(env) }),
        // SPEC-1/R-20, DSN-1/RZ-20: nguồn là DynamoDB của app cũ (PLAN-2/TK-26); thiếu LEGACY_AWS_REGION thì lệnh thoát 1 (fail-closed).
        (0, migrate_accounts_command_1.createMigrateAccountsCommand)({
            logger,
            source: legacyAccountSource(env),
            open: () => {
                const pool = (0, pool_1.createPoolFromEnv)(env, { logger });
                return { pool, close: () => pool.end() };
            },
        }),
        // SPEC-2/R-22, DSN-1/RZ-43: hub và alias của app cũ. `--preview` chỉ cần DynamoDB và PostgreSQL; `--apply` còn dựng Google từ CONFIG_FILE
        // (migrateGoogle); thiếu CONFIG_FILE hay khóa cấu hình thì ném và lệnh exit 1 (fail-closed).
        (0, migrate_command_1.createMigrateCommand)({
            logger,
            reader: legacyOldAppReader(env),
            open: () => {
                migratePool = (0, pool_1.createPoolFromEnv)(env, { logger });
                const pool = migratePool;
                return { pool, close: () => pool.end() };
            },
            google: () => migrateGoogle(env, migratePool, logger),
        }),
    ];
}
const io = { out: (line) => console.log(line), err: (line) => console.error(line) };
if (typeof module !== 'undefined' && require.main === module) {
    runOpsCli(process.argv.slice(2), defaultCommands(process.env), io).then((code) => {
        process.exitCode = code;
    }, () => {
        io.err('ops-cli: lỗi không mong đợi');
        process.exitCode = exports.EXIT_FAILURE;
    });
}
else if (/[\\/]ops-cli[\\/]main\.[cm]?[jt]s$/.test(process.argv[1] ?? '')) {
    // Được chạy trực tiếp nhưng không ở dạng CommonJS (ví dụ ESM): không có require.main nên không chạy được lệnh.
    io.err('ops-cli: phải chạy bằng CommonJS: node dist/ops-cli/main.js <lệnh> [tham số]');
    process.exitCode = exports.EXIT_FAILURE;
}
