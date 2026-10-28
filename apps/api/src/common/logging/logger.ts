import pino, { type DestinationStream, type Logger } from 'pino';

export const REDACTED = '[REDACTED]';

// Tên trường không được vào log: mật khẩu, token, bí mật, nội dung thư/tài liệu/file (SPEC-4/R-17).
const SENSITIVE_KEYS = [
  'password',
  'newPassword',
  'oldPassword',
  'currentPassword',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'secret',
  'clientSecret',
  'privateKey',
  'authorization',
  'cookie',
  'body',
  'subject',
  'snippet',
  'html',
  'text',
  'raw',
  'content',
  'attachments',
];

// Pino chỉ che theo đường dẫn cố định; che mỗi tên ở độ sâu 0 tới 4 để trường lồng nhau vẫn bị che.
const MAX_DEPTH = 4;

export const REDACT_PATHS: string[] = SENSITIVE_KEYS.flatMap((key) =>
  Array.from({ length: MAX_DEPTH + 1 }, (_, depth) => [...Array<string>(depth).fill('*'), key].join('.')),
);

export interface LoggerOptions {
  // Mặc định ghi ra stdout; Docker log driver awslogs đẩy về CloudWatch Logs (DSN-1/DEC-14).
  stream?: DestinationStream;
  level?: string;
}

// SPEC-4/R-17: log JSON có cấu trúc, che mật khẩu, token, bí mật và nội dung mail.
export function createLogger(options: LoggerOptions = {}): Logger {
  return pino(
    {
      level: options.level ?? 'info',
      redact: { paths: REDACT_PATHS, censor: REDACTED },
    },
    options.stream ?? process.stdout,
  );
}
