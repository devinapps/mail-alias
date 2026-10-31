"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.workerCommands = exports.EXIT_USAGE = exports.EXIT_FAILURE = exports.EXIT_OK = void 0;
exports.findWorkerCommand = findWorkerCommand;
exports.printWorkerUsage = printWorkerUsage;
exports.runWorkerCommand = runWorkerCommand;
// Registry lệnh worker (DSN-1/CMP-13): `node dist/worker.js <lệnh> [tham số]`, chạy qua SSM Run Command hoặc Operator
// (API-92 `live-check`, API-93 `scope-check`). Lệnh mới đăng ký bằng cách đưa một WorkerCommand vào `workerCommands`.
const live_check_1 = require("./live-check");
exports.EXIT_OK = 0;
exports.EXIT_FAILURE = 1;
exports.EXIT_USAGE = 2;
exports.workerCommands = [(0, live_check_1.createDefaultLiveCheckCommand)()];
function findWorkerCommand(commands, name) {
    return commands.find((candidate) => candidate.name === name);
}
function printWorkerUsage(commands, io) {
    io.err('Usage: worker [lệnh] [tham số]  (không có lệnh: chạy các job theo lịch)');
    for (const command of commands)
        io.err(`  ${command.usage}`);
}
// Lệnh không biết thì in usage và exit 2, không chạy gì.
// Lệnh ném lỗi, hoặc trả exit code không phải số nguyên từ 0 đến 255, thì exit 1.
// Chi tiết lỗi không được in vì có thể mang bí mật; lệnh tự báo nguyên nhân qua `io`.
async function runWorkerCommand(commands, name, args, io) {
    const command = findWorkerCommand(commands, name);
    if (!command) {
        printWorkerUsage(commands, io);
        return exports.EXIT_USAGE;
    }
    try {
        const code = await command.run(args, io);
        return Number.isInteger(code) && code >= 0 && code <= 255 ? code : exports.EXIT_FAILURE;
    }
    catch {
        io.err(`worker: lệnh ${command.name} lỗi không mong đợi`);
        return exports.EXIT_FAILURE;
    }
}
