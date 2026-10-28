import { readFileSync } from 'node:fs';
import { parse, type YAMLParseError } from 'yaml';
import { type AppConfig, configSchema } from './config.schema';

export class ConfigError extends Error {
  constructor(
    message: string,
    readonly keys: string[],
  ) {
    super(message);
    this.name = 'ConfigError';
  }
}

function valueAt(data: unknown, path: PropertyKey[]): unknown {
  let current = data;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return current;
}

// Thông báo lỗi của thư viện YAML chép cả dòng nguồn, có thể là giá trị bí mật; chỉ giữ vị trí dòng và cột.
function parseYaml(text: string): unknown {
  try {
    return parse(text);
  } catch (error) {
    const position = (error as Partial<YAMLParseError>).linePos?.[0];
    const where = position ? ` (dòng ${position.line}, cột ${position.col})` : '';
    throw new ConfigError(`Tệp cấu hình không phải YAML hợp lệ${where}`, []);
  }
}

// SPEC-4/R-04, DSN-1/RZ-80: thiếu khóa bắt buộc, khóa sai hoặc khóa lạ thì lỗi nêu tên khóa.
export function parseConfig(text: string): AppConfig {
  const data = parseYaml(text);
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ConfigError('Tệp cấu hình phải là một mapping', []);
  }
  const result = configSchema.safeParse(data);
  if (result.success) return result.data;

  const keys: string[] = [];
  const lines: string[] = [];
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
    lines.push(
      valueAt(data, issue.path) === undefined
        ? `Thiếu khóa cấu hình bắt buộc: ${key}`
        : `Khóa cấu hình không hợp lệ: ${key} (${issue.message})`,
    );
  }
  throw new ConfigError(lines.join('\n'), keys);
}

export function loadConfig(file: string): AppConfig {
  return parseConfig(readFileSync(file, 'utf8'));
}

export interface ExitOptions {
  exit?: (code: number) => never;
  log?: (message: string) => void;
}

// Lúc khởi động: cấu hình lỗi thì tiến trình thoát với mã 1 và nêu tên khóa.
export function loadConfigOrExit(
  file: string,
  { exit = process.exit, log = console.error }: ExitOptions = {},
): AppConfig {
  try {
    return loadConfig(file);
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    return exit(1);
  }
}

// Tệp cấu hình theo môi trường do pipeline chép lên máy; đường dẫn lấy từ CONFIG_FILE.
export function loadConfigFromEnvOrExit(
  env: Record<string, string | undefined>,
  { exit = process.exit, log = console.error }: ExitOptions = {},
): AppConfig {
  const file = env.CONFIG_FILE;
  if (!file) {
    log('Thiếu biến môi trường CONFIG_FILE (đường dẫn tới tệp cấu hình của môi trường)');
    return exit(1);
  }
  return loadConfigOrExit(file, { exit, log });
}
