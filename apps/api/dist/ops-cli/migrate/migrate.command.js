"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createMigrateCommand = createMigrateCommand;
const migrate_service_1 = require("./migrate.service");
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const USAGE = 'Usage: ops-cli migrate <--preview|--apply>';
// DSN-1/RZ-43, DSN-1/DEC-17: `--preview` đọc app cũ và liệt kê, không ghi gì; `--apply` dừng nếu có lỗi dữ liệu, rồi chuyển hub và alias theo address
// (idempotent), giữ chỗ kind migrate và chạy hai thư thử. Exit 1 khi có lỗi dữ liệu hay alias chưa qua kiểm ready.
function createMigrateCommand(deps) {
    return {
        name: 'migrate',
        usage: USAGE.replace('Usage: ops-cli ', ''),
        async run(args, io) {
            const mode = args.length === 1 ? args[0] : undefined;
            if (mode !== '--preview' && mode !== '--apply') {
                io.err(USAGE);
                return EXIT_USAGE;
            }
            let handle;
            try {
                const old = await deps.reader.read();
                handle = deps.open();
                const service = new migrate_service_1.MigrateService(handle.pool);
                const problems = service.problems(old);
                if (problems.length > 0) {
                    io.out(`migrate: ${problems.length} mục cần xử lý trước khi chuyển`);
                    for (const problem of problems)
                        io.out(`${problem.reason}\t${problem.address}`);
                    return EXIT_FAILURE;
                }
                if (mode === '--preview') {
                    for (const line of await service.preview(old))
                        io.out(`${line.kind}\t${line.address}\t${line.detail}`);
                    io.out('migrate: xem trước, chưa đổi gì');
                    return EXIT_OK;
                }
                const result = await service.apply(old, deps.google());
                io.out(`migrate: ${result.hubs} hub, ${result.aliases} alias`);
                if (result.failed.length > 0) {
                    io.out(`migrate: ${result.failed.length} alias chưa qua kiểm ready, chạy lại để thử tiếp`);
                    for (const address of result.failed)
                        io.out(`not_ready\t${address}`);
                    return EXIT_FAILURE;
                }
                return EXIT_OK;
            }
            catch (error) {
                // Không chép lỗi ra màn hình: có thể mang giá trị từ kho; chi tiết ở log.
                deps.logger.error({ err: error }, 'migrate lỗi');
                io.err('migrate: không chạy được; xem log');
                return EXIT_FAILURE;
            }
            finally {
                await handle?.close();
            }
        },
    };
}
