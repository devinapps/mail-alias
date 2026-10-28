import { ConfigError, loadConfig } from './config.loader';

// Tên gọi của các cài đặt bắt buộc (SPEC-4/AC-12: lỗi trên pipeline nêu tên cài đặt, không chỉ tên khóa).
const SETTING_NAMES: Record<string, string> = {
  'ops.mailbox': 'địa chỉ hộp thư vận hành',
  'release.lock_stale_after': 'thời hạn để khóa phát hành bị coi là quá hạn',
  'web.origin': 'origin web của môi trường',
  'http.body_limit_bytes': 'giới hạn dung lượng body của request',
};

export interface CheckIo {
  out: (message: string) => void;
  err: (message: string) => void;
}

function describeFailure(error: ConfigError): string {
  const names = error.keys
    .filter((key) => key in SETTING_NAMES)
    .map((key) => `  ${key}: ${SETTING_NAMES[key]}`);
  const lines = ['config-check: tệp cấu hình không hợp lệ', error.message];
  if (names.length > 0) lines.push('Tên gọi của cài đặt:', ...names);
  return lines.join('\n');
}

// SPEC-4/R-04, DSN-1/RZ-80: nạp tệp theo schema cấu hình; lỗi thì mã 1 và chỉ nêu tên khóa, không in giá trị.
export function runConfigCheck(args: string[], { out, err }: CheckIo): number {
  const file = args[0];
  if (!file) {
    err('Cách dùng: config-check <đường dẫn tệp cấu hình>');
    return 1;
  }
  try {
    loadConfig(file);
  } catch (error) {
    err(
      error instanceof ConfigError
        ? describeFailure(error)
        : `config-check: không đọc được tệp cấu hình ${file}`,
    );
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
