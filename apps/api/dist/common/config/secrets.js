"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SecretsError = exports.secretParameterName = void 0;
exports.loadSecrets = loadSecrets;
exports.loadSecretsOrExit = loadSecretsOrExit;
const zod_1 = require("zod");
// SPEC-4/R-05, DSN-1/RZ-81: tệp cấu hình chỉ chứa tên tham số SSM SecureString `/<env>/secrets/<tên>`, không chứa giá trị.
exports.secretParameterName = zod_1.z
    .string()
    .regex(/^\/[a-z0-9-]+\/secrets(\/(?!\.{1,2}(\/|$))[A-Za-z0-9_.-]+)+$/, 'phải là tên tham số SSM dạng /<env>/secrets/<tên>');
class SecretsError extends Error {
    keys;
    constructor(message, keys) {
        super(message);
        this.keys = keys;
        this.name = 'SecretsError';
    }
}
exports.SecretsError = SecretsError;
// Thông báo lỗi của client SSM có thể chép giá trị, nên chỉ giữ loại lỗi.
function reason(error) {
    return error instanceof Error ? error.name : 'lỗi không xác định';
}
// DSN-1/RZ-81: đọc giá trị mới nhất từ SSM mỗi lần khởi động, không cache giữa các lần.
// Kiểm cấu hình trước khi gọi SSM: tham chiếu không phải tên tham số (có thể là giá trị bí mật trần, SPEC-4/R-05)
// hoặc khóa bắt buộc vắng thì lỗi chỉ nêu tên khóa, không bao giờ nêu giá trị.
async function loadSecrets(refs, ssm, required) {
    const values = {};
    const keys = [];
    const lines = [];
    for (const [key, name] of Object.entries(refs)) {
        if (!exports.secretParameterName.safeParse(name).success) {
            keys.push(key);
            lines.push(`giá trị cấu hình của ${key} không phải tên tham số SSM`);
        }
    }
    for (const key of required) {
        if (!Object.prototype.hasOwnProperty.call(refs, key)) {
            keys.push(key);
            lines.push(`Thiếu bí mật bắt buộc ${key} trong cấu hình`);
        }
    }
    if (keys.length > 0)
        throw new SecretsError(lines.join('\n'), keys);
    for (const [key, name] of Object.entries(refs)) {
        let value;
        let failure = 'tham số không tồn tại hoặc rỗng';
        try {
            value = (await ssm.getParameter({ Name: name, WithDecryption: true })).Parameter?.Value;
        }
        catch (error) {
            failure = reason(error);
        }
        if (value?.trim()) {
            values[key] = value;
        }
        else {
            keys.push(key);
            lines.push(`Không đọc được bí mật ${key} từ tham số SSM ${name}: ${failure}`);
        }
    }
    if (keys.length > 0)
        throw new SecretsError(lines.join('\n'), keys);
    return values;
}
// DSN-1/IC-07: thiếu bí mật thì tiến trình thoát với mã 1, thông báo nêu tên khóa và tên tham số.
async function loadSecretsOrExit(refs, ssm, required, { exit = process.exit, log = console.error } = {}) {
    try {
        return await loadSecrets(refs, ssm, required);
    }
    catch (error) {
        log(error instanceof Error ? error.message : String(error));
        return exit(1);
    }
}
