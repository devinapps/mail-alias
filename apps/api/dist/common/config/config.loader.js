"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfigError = void 0;
exports.parseConfig = parseConfig;
exports.loadConfig = loadConfig;
exports.loadConfigOrExit = loadConfigOrExit;
exports.loadConfigFromEnvOrExit = loadConfigFromEnvOrExit;
const node_fs_1 = require("node:fs");
const yaml_1 = require("yaml");
const config_schema_1 = require("./config.schema");
class ConfigError extends Error {
    keys;
    constructor(message, keys) {
        super(message);
        this.keys = keys;
        this.name = 'ConfigError';
    }
}
exports.ConfigError = ConfigError;
function valueAt(data, path) {
    let current = data;
    for (const key of path) {
        if (typeof current !== 'object' || current === null)
            return undefined;
        current = current[key];
    }
    return current;
}
// Thông báo lỗi của thư viện YAML chép cả dòng nguồn, có thể là giá trị bí mật; chỉ giữ vị trí dòng và cột.
function parseYaml(text) {
    try {
        return (0, yaml_1.parse)(text);
    }
    catch (error) {
        const position = error.linePos?.[0];
        const where = position ? ` (dòng ${position.line}, cột ${position.col})` : '';
        throw new ConfigError(`Tệp cấu hình không phải YAML hợp lệ${where}`, []);
    }
}
// SPEC-4/R-04, DSN-1/RZ-80: thiếu khóa bắt buộc, khóa sai hoặc khóa lạ thì lỗi nêu tên khóa.
function parseConfig(text) {
    const data = parseYaml(text);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new ConfigError('Tệp cấu hình phải là một mapping', []);
    }
    const result = config_schema_1.configSchema.safeParse(data);
    if (result.success)
        return result.data;
    const keys = [];
    const lines = [];
    for (const issue of result.error.issues) {
        if (issue.code === 'unrecognized_keys') {
            for (const name of issue.keys) {
                const key = [...issue.path, name].join('.');
                keys.push(key);
                lines.push(`Khóa cấu hình không được biết: ${key}`);
            }
            continue;
        }
        const key = issue.path.join('.');
        keys.push(key);
        lines.push(valueAt(data, issue.path) === undefined
            ? `Thiếu khóa cấu hình bắt buộc: ${key}`
            : `Khóa cấu hình không hợp lệ: ${key} (${issue.message})`);
    }
    throw new ConfigError(lines.join('\n'), keys);
}
function loadConfig(file) {
    return parseConfig((0, node_fs_1.readFileSync)(file, 'utf8'));
}
// Lúc khởi động: cấu hình lỗi thì tiến trình thoát với mã 1 và nêu tên khóa.
function loadConfigOrExit(file, { exit = process.exit, log = console.error } = {}) {
    try {
        return loadConfig(file);
    }
    catch (error) {
        log(error instanceof Error ? error.message : String(error));
        return exit(1);
    }
}
// Tệp cấu hình theo môi trường do pipeline chép lên máy; đường dẫn lấy từ CONFIG_FILE.
function loadConfigFromEnvOrExit(env, { exit = process.exit, log = console.error } = {}) {
    const file = env.CONFIG_FILE;
    if (!file) {
        log('Thiếu biến môi trường CONFIG_FILE (đường dẫn tới tệp cấu hình của môi trường)');
        return exit(1);
    }
    return loadConfigOrExit(file, { exit, log });
}
