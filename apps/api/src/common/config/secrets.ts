import { z } from 'zod';
import type { ExitOptions } from './config.loader';

// Phần của client AWS SSM mà app dùng (GetParameter); bản thật bọc @aws-sdk/client-ssm, test dùng bản giả.
export interface SsmClient {
  getParameter(input: { Name: string; WithDecryption: boolean }): Promise<{ Parameter?: { Value?: string } }>;
}

// SPEC-4/R-05, DSN-1/RZ-81: tệp cấu hình chỉ chứa tên tham số SSM SecureString `/<env>/secrets/<tên>`, không chứa giá trị.
export const secretParameterName = z
  .string()
  .regex(/^\/[a-z0-9-]+\/secrets\/[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/, 'phải là tên tham số SSM dạng /<env>/secrets/<tên>');

export class SecretsError extends Error {
  constructor(
    message: string,
    readonly keys: string[],
  ) {
    super(message);
    this.name = 'SecretsError';
  }
}

// Thông báo lỗi của client SSM có thể chép giá trị, nên chỉ giữ loại lỗi.
function reason(error: unknown): string {
  return error instanceof Error ? error.name : 'lỗi không xác định';
}

// SPEC-4/AC-16, DSN-1/RZ-81: đọc giá trị mới nhất từ SSM mỗi lần khởi động, không cache giữa các lần;
// xoay bí mật là cập nhật SSM rồi khởi động lại, không đổi code hay cấu hình.
export async function loadSecrets(
  refs: Record<string, string>,
  ssm: SsmClient,
): Promise<Record<string, string>> {
  const values: Record<string, string> = {};
  const keys: string[] = [];
  const lines: string[] = [];
  for (const [key, name] of Object.entries(refs)) {
    let value: string | undefined;
    let failure = 'tham số không tồn tại hoặc rỗng';
    try {
      value = (await ssm.getParameter({ Name: name, WithDecryption: true })).Parameter?.Value;
    } catch (error) {
      failure = reason(error);
    }
    if (value) {
      values[key] = value;
    } else {
      keys.push(key);
      lines.push(`Không đọc được bí mật ${key} từ tham số SSM ${name}: ${failure}`);
    }
  }
  if (keys.length > 0) throw new SecretsError(lines.join('\n'), keys);
  return values;
}

// DSN-1/IC-07: thiếu bí mật thì tiến trình thoát với mã 1, thông báo nêu tên khóa và tên tham số.
export async function loadSecretsOrExit(
  refs: Record<string, string>,
  ssm: SsmClient,
  { exit = process.exit, log = console.error }: ExitOptions = {},
): Promise<Record<string, string>> {
  try {
    return await loadSecrets(refs, ssm);
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    return exit(1);
  }
}
