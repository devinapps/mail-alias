import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// SPEC-2/R-15, DSN-1/IC-03, DSN-1/RZ-36: backend tới Google chỉ bằng token ngắn hạn trong bộ nhớ; không kho nào (mã nguồn, cấu hình,
// thư mục file, schema, gói triển khai) được giữ file key service account, refresh token hay mật khẩu cá nhân.
//
// Hàm quét này bổ sung cho gitleaks (infra/scripts/secret-scan.sh, quét lịch sử git theo mẫu bí mật chung): nó quét CẤU TRÚC, gồm cả
// thư mục không nằm trong git (thư mục file tạm của môi trường đang chạy) và tên cột của schema DB.
//
// Phát hiện chỉ gồm đường dẫn, loại và số dòng; không bao giờ chứa giá trị bí mật.

export type CredentialFindingKind =
  | 'service_account_key' // file key JSON của service account (khóa định danh và khóa riêng)
  | 'private_key' // khối khóa riêng dạng PEM
  | 'refresh_token' // refresh token OAuth của Google, hay khóa refresh_token mang giá trị
  | 'google_token' // access token OAuth của Google
  | 'personal_password' // khóa cấu hình mật khẩu Google cá nhân mang giá trị
  | 'credential_column'; // cột schema DB có chỗ chứa token, khóa hay mật khẩu thô

export interface CredentialFinding {
  path: string;
  kind: CredentialFindingKind;
  /** Số dòng bắt đầu từ 1. */
  line: number;
}

const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(['node_modules', '.git', 'dist', 'coverage', 'test-results']);
const BINARY_SNIFF_BYTES = 8000;

// Vế "không phải giá trị": tham chiếu biến môi trường hay mẫu thay thế, chuỗi rỗng, null.
function isReference(raw: string): boolean {
  const value = raw.replace(/^["']|["']$/g, '').trim();
  return value === '' || /^(?:\$|\{\{|<|process\.|null$|~$)/i.test(value);
}

const VALUE = '("[^"]*"|\'[^\']*\'|[^\\s#,}]+)';

const SERVICE_ACCOUNT_MARKER = /["']?\btype["']?\s*[:=]\s*["']?service_account["']?/;
const PRIVATE_KEY_FIELD = /["']?private_key["']?\s*[:=]/;
const PEM_PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const REFRESH_TOKEN_VALUE = /(?<![A-Za-z0-9_-])1\/\/[0-9A-Za-z_-]{20,}/;
const REFRESH_TOKEN_KEY = new RegExp(`refresh[_-]?token["']?\\s*[:=]\\s*${VALUE}`, 'i');
const GOOGLE_ACCESS_TOKEN = /(?<![A-Za-z0-9_-])ya29\.[0-9A-Za-z_-]{20,}/;
const PERSONAL_PASSWORD_KEY = new RegExp(
  `(?:google|gmail|workspace|personal|admin|directory|app)[_.-]?password["']?\\s*[:=]\\s*${VALUE}`,
  'i',
);

// Cột schema: tên chắc chắn chứa thông tin đăng nhập (tên cột `*_hash` của mật khẩu và token phiên không khớp).
const CREDENTIAL_COLUMN_NAME =
  /^(?:(?:refresh|access|id|oauth|auth|google|gmail|bearer|api)_token|token|private_key|service_account(?:_key|_json)?|sa_key|credentials?(?:_json)?|client_secret|secret|password|passwd|plain_password|plaintext_password|personal_password|(?:google|gmail|workspace|directory|admin)_password)$/i;
// Cột nhị phân hay JSON mang tên khóa, bí mật hay token mà không phải bản băm.
const SECRET_LIKE_COLUMN_NAME = /(?:key|secret|token)/i;
const HASH_LIKE_COLUMN_NAME = /(?:hash|digest|fingerprint)/i;
const OPAQUE_COLUMN_TYPE = /^(?:bytea|json|jsonb)$/i;

const COLUMN_DECLARATION = /(?:^|[(,])\s*"?([A-Za-z_]\w*)"?\s+([A-Za-z_]\w*)/g;
const ADD_COLUMN = /\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([A-Za-z_]\w*)"?\s+([A-Za-z_]\w*)/gi;

function isCredentialColumn(name: string, type: string): boolean {
  if (CREDENTIAL_COLUMN_NAME.test(name)) return true;
  return OPAQUE_COLUMN_TYPE.test(type) && SECRET_LIKE_COLUMN_NAME.test(name) && !HASH_LIKE_COLUMN_NAME.test(name);
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

function scanSqlColumns(content: string): number[] {
  const lines: number[] = [];
  stripSqlComments(content)
    .split('\n')
    .forEach((text, index) => {
      for (const pattern of [COLUMN_DECLARATION, ADD_COLUMN]) {
        for (const match of text.matchAll(pattern)) {
          if (isCredentialColumn(match[1] ?? '', match[2] ?? '')) lines.push(index + 1);
        }
      }
    });
  return lines;
}

function scanContent(content: string, isSql: boolean): Array<Pick<CredentialFinding, 'kind' | 'line'>> {
  const found = new Map<string, Pick<CredentialFinding, 'kind' | 'line'>>();
  const add = (kind: CredentialFindingKind, line: number): void => {
    found.set(`${kind}:${line}`, { kind, line });
  };

  const lines = content.split('\n');
  lines.forEach((text, index) => {
    const line = index + 1;
    if (SERVICE_ACCOUNT_MARKER.test(text)) add('service_account_key', line);
    if (PEM_PRIVATE_KEY.test(text)) add('private_key', line);
    if (REFRESH_TOKEN_VALUE.test(text)) add('refresh_token', line);
    const refreshKey = REFRESH_TOKEN_KEY.exec(text);
    if (refreshKey && !isReference(refreshKey[1] ?? '') && (refreshKey[1] ?? '').replace(/["']/g, '').length >= 8) {
      add('refresh_token', line);
    }
    if (GOOGLE_ACCESS_TOKEN.test(text)) add('google_token', line);
    const password = PERSONAL_PASSWORD_KEY.exec(text);
    if (password && !isReference(password[1] ?? '')) add('personal_password', line);
  });
  if (isSql) for (const line of scanSqlColumns(content)) add('credential_column', line);

  // SPEC-2/R-15: một dấu "type" service account chỉ là file key khi có kèm trường khóa riêng; khi đó khối PEM trong cùng file
  // không báo riêng lần nữa.
  const all = [...found.values()];
  const isKeyFile = all.some((f) => f.kind === 'service_account_key') && (PRIVATE_KEY_FIELD.test(content) || PEM_PRIVATE_KEY.test(content));
  return all
    .filter((f) => (f.kind === 'service_account_key' ? isKeyFile : !(isKeyFile && f.kind === 'private_key')))
    .sort((a, b) => a.line - b.line);
}

async function* walk(path: string): AsyncGenerator<string> {
  let info;
  try {
    info = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (info.isSymbolicLink()) return;
  if (info.isFile()) {
    yield path;
    return;
  }
  if (!info.isDirectory()) return;
  const entries = (await readdir(path, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.isDirectory() && SKIPPED_DIRECTORIES.has(entry.name)) continue;
    yield* walk(join(path, entry.name));
  }
}

/**
 * Quét các đường dẫn gốc (thư mục hay file) tìm thông tin đăng nhập; trả danh sách phát hiện, rỗng nghĩa là sạch.
 * Đường dẫn không tồn tại bị bỏ qua; link tượng trưng không được theo; file nhị phân bị bỏ qua.
 */
export async function scanCredentials(roots: readonly string[]): Promise<CredentialFinding[]> {
  const findings: CredentialFinding[] = [];
  for (const root of roots) {
    for await (const file of walk(root)) {
      const buffer = await readFile(file);
      if (buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)) continue;
      for (const hit of scanContent(buffer.toString('utf8'), file.toLowerCase().endsWith('.sql'))) {
        findings.push({ path: file, kind: hit.kind, line: hit.line });
      }
    }
  }
  return findings;
}
