import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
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

// SPEC-4/R-04, DSN-1/RZ-80: thiếu khóa bắt buộc hoặc khóa sai thì lỗi nêu tên khóa.
export function parseConfig(text: string): AppConfig {
  const data: unknown = parse(text) ?? {};
  const result = configSchema.safeParse(data);
  if (result.success) return result.data;

  const keys: string[] = [];
  const lines: string[] = [];
  for (const issue of result.error.issues) {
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
