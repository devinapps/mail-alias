"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runConfigCheck = runConfigCheck;
const config_loader_1 = require("./config.loader");
// Tên gọi của các cài đặt bắt buộc (SPEC-4/AC-12: lỗi trên pipeline nêu tên cài đặt, không chỉ tên khóa).
const SETTING_NAMES = new Map([
    ['ops.mailbox', 'địa chỉ hộp thư vận hành'],
    ['release.lock_stale_after', 'thời hạn để khóa phát hành bị coi là quá hạn'],
    ['web.origin', 'origin web của môi trường'],
    ['http.body_limit_bytes', 'giới hạn dung lượng body của request'],
    ['company.allowed_domains', 'domain được phép của địa chỉ'],
    ['google.directory_admin', 'quản trị viên directory của Google Workspace'],
    ['google.probe_mailboxes', 'hộp thư kiểm tra của Google Workspace'],
    ['google.service_account', 'service account được cấp delegation của Google Workspace'],
    ['google.wif_audience', 'audience của pool Workload Identity Federation'],
    ['google.aws_region', 'region AWS ký yêu cầu đổi danh tính sang Google'],
    ['gmail_push.topic', 'Pub/Sub topic của Gmail push'],
]);
function describeFailure(error) {
    const names = error.keys.flatMap((key) => {
        const name = SETTING_NAMES.get(key);
        return name === undefined ? [] : [`  ${key}: ${name}`];
    });
    const lines = ['config-check: tệp cấu hình không hợp lệ', error.message];
    if (names.length > 0)
        lines.push('Tên gọi của cài đặt:', ...names);
    return lines.join('\n');
}
// Lỗi hệ thống tệp của Node (ENOENT, EISDIR...) có errno; lỗi khác là lỗi lập trình, không được báo như tệp không đọc được.
function isSystemError(error) {
    return error instanceof Error && 'errno' in error && typeof error.code === 'string';
}
// SPEC-4/R-04, DSN-1/RZ-80: nạp tệp theo schema cấu hình; lỗi thì mã 1 và chỉ nêu tên khóa, không in giá trị.
function runConfigCheck(args, { out, err }) {
    const file = args[0];
    if (!file) {
        err('Cách dùng: config-check <đường dẫn tệp cấu hình>');
        return 1;
    }
    try {
        (0, config_loader_1.loadConfig)(file);
    }
    catch (error) {
        if (error instanceof config_loader_1.ConfigError) {
            err(describeFailure(error));
        }
        else if (isSystemError(error)) {
            // Chỉ nêu đường dẫn và mã lỗi; không dùng error.message vì có thể kèm nội dung.
            err(`config-check: không đọc được tệp cấu hình ${file} (${error.code})`);
        }
        else {
            throw error;
        }
        return 1;
    }
    out('config-check: cấu hình hợp lệ');
    return 0;
}
if (require.main === module) {
    process.exitCode = runConfigCheck(process.argv.slice(2), {
        out: (message) => process.stdout.write(`${message}\n`),
        err: (message) => process.stderr.write(`${message}\n`),
    });
}
