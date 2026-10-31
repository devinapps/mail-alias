import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanCredentials } from '../../src/google/credential-scan';

// Giá trị giả dựng lúc chạy từ mảnh ghép: mã nguồn không chứa literal một key hay token dạng thật
// (secret-scan.sh và gitleaks quét cả lịch sử, DSN-1/RZ-81).
const BODY = ['fakeFAKE', 'fake0123', 'fakeFAKE', 'fake4567'].join('');
const fakeServiceAccountKey = (): string =>
  JSON.stringify({
    type: ['service', 'account'].join('_'),
    project_id: 'demo-project',
    private_key: ['-----BEGIN', 'PRIVATE', 'KEY-----\n'].join(' ') + BODY + '\n' + ['-----END', 'PRIVATE', 'KEY-----\n'].join(' '),
    client_email: 'sa@demo-project.iam.example',
  });
const fakeRefreshToken = (): string => ['1', '', BODY].join('/');
const fakeAccessToken = (): string => ['ya29', BODY].join('.');

const REPO_ROOT = resolve(__dirname, '../../../..');

describe('credential-scan', () => {
  let dir: string;
  const put = (rel: string, content: string): string => {
    const file = join(dir, rel);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, content);
    return file;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'credential-scan-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('một file key service account đặt thử trong thư mục file thì quét báo lỗi, không in giá trị bí mật', async () => {
    const file = put('files/key.json', fakeServiceAccountKey());

    const findings = await scanCredentials([dir]);

    expect(findings).toEqual([expect.objectContaining({ path: file, kind: 'service_account_key' })]);
    expect(JSON.stringify(findings)).not.toContain(BODY);
  });

  it('một private key dạng PEM trong file bất kỳ thì quét báo private_key', async () => {
    const file = put('files/cert.pem', ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----\n'].join(' ') + BODY + '\n');

    const findings = await scanCredentials([dir]);

    expect(findings.map((f) => [f.path, f.kind])).toEqual([[file, 'private_key']]);
  });

  it('một refresh token giả trong cấu hình thì quét báo refresh_token kèm số dòng, không in giá trị', async () => {
    const file = put('config/prod.yaml', `ops:\n  note: x\n  saved: ${fakeRefreshToken()}\n`);

    const findings = await scanCredentials([dir]);

    expect(findings).toEqual([{ path: file, kind: 'refresh_token', line: 3 }]);
    expect(JSON.stringify(findings)).not.toContain(BODY);
  });

  it('khóa refresh_token có giá trị trong JSON thì báo refresh_token', async () => {
    const file = put('tmp/state.json', JSON.stringify({ refresh_token: 'abcdefghijklmnop' }));

    expect((await scanCredentials([file])).map((f) => f.kind)).toEqual(['refresh_token']);
  });

  it('một access token Google giả thì báo google_token', async () => {
    const file = put('tmp/cache.txt', `bearer ${fakeAccessToken()}\n`);

    expect(await scanCredentials([file])).toEqual([{ path: file, kind: 'google_token', line: 1 }]);
  });

  it('mật khẩu cá nhân trong cấu hình hay Dockerfile thì báo personal_password; mật khẩu của app trong seed thì không', async () => {
    const yaml = put('cfg/a.yaml', 'google:\n  admin_password: "hunter2hunter2"\n');
    const docker = put('docker/Dockerfile', 'FROM node:22\nENV GOOGLE_PASSWORD=hunter2hunter2\n');
    put('seed/seed-data.json', JSON.stringify({ accounts: [{ role: 'alias', password: 'Cu#12345' }] }));
    put('cfg/ref.yaml', 'google:\n  admin_password: ${ADMIN_PASSWORD}\n  other_password: ""\n');

    const findings = await scanCredentials([dir]);

    expect(findings.map((f) => [f.path, f.kind, f.line]).sort()).toEqual(
      [
        [yaml, 'personal_password', 2],
        [docker, 'personal_password', 2],
      ].sort(),
    );
  });

  it('schema có cột chứa refresh token, token Google, key hay mật khẩu thô thì báo credential_column theo dòng khai báo cột', async () => {
    const sql = put(
      'migrations/0001.sql',
      [
        'CREATE TABLE google_link (',
        '  id uuid PRIMARY KEY,',
        '  refresh_token text NOT NULL,',
        '  password text,',
        '  signing_key bytea,',
        '  token_hash bytea,',
        '  password_hash text NOT NULL,',
        '  must_change_password boolean',
        ');',
        'ALTER TABLE hub ADD COLUMN IF NOT EXISTS access_token text;',
        '-- google_token text  (chú thích không tính)',
      ].join('\n'),
    );

    const findings = await scanCredentials([dir]);

    expect(findings.map((f) => [f.path, f.kind, f.line])).toEqual([
      [sql, 'credential_column', 3],
      [sql, 'credential_column', 4],
      [sql, 'credential_column', 5],
      [sql, 'credential_column', 10],
    ]);
  });

  it('cây sạch thì không báo gì, bỏ qua node_modules và file nhị phân', async () => {
    put('src/app.ts', 'export const answer = 42;\n');
    put('config/dev.yaml', 'ops:\n  mailbox: ops@example.test\nmail:\n  signing_key_param: /local/secrets/mail-signing-key\n');
    put('node_modules/pkg/key.json', fakeServiceAccountKey());
    writeFileSync(join(dir, 'blob.bin'), Buffer.concat([Buffer.from([0, 1, 2, 3]), Buffer.from(fakeRefreshToken())]));

    expect(await scanCredentials([dir])).toEqual([]);
  });

  it('nhận cả đường dẫn file và bỏ qua đường dẫn không tồn tại', async () => {
    const file = put('one.json', fakeServiceAccountKey());

    const findings = await scanCredentials([file, join(dir, 'khong-co')]);

    expect(findings.map((f) => f.kind)).toEqual(['service_account_key']);
  });

  // SPEC-2/R-15
  it('SPEC-2/AC-48: quét cây repo thật (mã nguồn, cấu hình, migration schema, Dockerfile) không có phát hiện', async () => {
    const roots = [
      'apps/api/src',
      'apps/web/src',
      'apps/web/index.html',
      'apps/api/package.json',
      'apps/web/package.json',
      'package.json',
      'pnpm-workspace.yaml',
      '.dockerignore',
      'infra/docker',
      'infra/compose',
      'infra/local',
      'infra/caddy',
      'infra/aws',
      'infra/scripts',
      'infra/load',
    ].map((rel) => join(REPO_ROOT, rel));

    const findings = await scanCredentials(roots);

    expect(findings).toEqual([]);
  });
});
