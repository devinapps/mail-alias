import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../scripts/secret-scan.sh');
const tmpRoot = mkdtempSync(join(tmpdir(), 'secret-scan-'));

// Khóa riêng giả hoàn toàn: thân chỉ là chữ FAKE mã hóa base64, không phải khóa thật.
// Ghép lúc chạy để chính tệp test này không khớp luật private-key khi bước quét đọc lịch sử repo.
const label = ['RSA', 'PRIVATE', 'KEY'].join(' ');
const fakeBody = Buffer.from('FAKE'.repeat(48)).toString('base64');
const fakePrivateKey = [`-----BEGIN ${label}-----`, fakeBody, `-----END ${label}-----`, ''].join('\n');

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function makeRepo(name: string): string {
  const dir = join(tmpRoot, name);
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  return dir;
}

function commitFile(dir: string, file: string, content: string, message: string): void {
  writeFileSync(join(dir, file), content);
  git(dir, 'add', file);
  git(dir, 'commit', '-q', '-m', message);
}

function scan(dir: string) {
  return spawnSync('bash', [script, dir], { encoding: 'utf8', timeout: 110_000 });
}

// Thư mục bin chỉ chứa các công cụ script cần (bash, git, dirname), cố ý không có gitleaks lẫn docker.
function minimalBin(name: string): string {
  const bin = join(tmpRoot, name);
  mkdirSync(bin);
  for (const tool of ['bash', 'git', 'dirname']) {
    const found = execFileSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim();
    symlinkSync(found, join(bin, tool));
  }
  return bin;
}

afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('secret-scan', () => {
  it('SPEC-4/AC-15 commit chứa khóa riêng làm bước quét lỗi', () => {
    const dir = makeRepo('leak');
    commitFile(dir, 'README.md', 'sạch\n', 'commit sạch');
    commitFile(dir, 'deploy.pem', fakePrivateKey, 'thêm khóa riêng');

    const result = scan(dir);

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/private-key/);
  }, 120_000);

  it('SPEC-4/AC-15 khóa riêng đã bị xóa ở commit sau vẫn bị phát hiện vì quét toàn bộ lịch sử', () => {
    const dir = makeRepo('history');
    commitFile(dir, 'deploy.pem', fakePrivateKey, 'thêm khóa riêng');
    git(dir, 'rm', '-q', 'deploy.pem');
    git(dir, 'commit', '-q', '-m', 'xóa khóa riêng');

    const result = scan(dir);

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/private-key/);
  }, 120_000);

  it('SPEC-4/AC-15 git worktree chứa khóa riêng trong lịch sử vẫn làm bước quét lỗi, không đọc 0 commit', () => {
    const main = makeRepo('wt-main');
    commitFile(main, 'deploy.pem', fakePrivateKey, 'thêm khóa riêng');
    const worktree = join(tmpRoot, 'wt-linked');
    git(main, 'worktree', 'add', '-q', '-b', 'nhanh', worktree);

    const result = scan(worktree);

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/private-key/);
  }, 120_000);

  it('SPEC-4/AC-15 repo sạch thì bước quét đạt với exit 0', () => {
    const dir = makeRepo('clean');
    commitFile(dir, 'README.md', 'không có bí mật\n', 'commit sạch');

    const result = scan(dir);

    expect(result.status, result.stdout + result.stderr).toBe(0);
  }, 120_000);

  it('SPEC-4/AC-15 bản clone nông (thiếu fetch-depth: 0) làm bước quét lỗi thay vì quét thiếu lịch sử', () => {
    const origin = makeRepo('origin');
    commitFile(origin, 'a.txt', 'một\n', 'một');
    commitFile(origin, 'b.txt', 'hai\n', 'hai');
    const shallow = join(tmpRoot, 'shallow');
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${origin}`, shallow]);

    const result = scan(shallow);

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/shallow|fetch-depth/);
  }, 120_000);

  it('SPEC-4/AC-15 thiếu cả gitleaks lẫn docker thì bước quét lỗi exit 2 với thông báo rõ', () => {
    const dir = makeRepo('no-tools');
    commitFile(dir, 'README.md', 'sạch\n', 'commit sạch');
    const bin = minimalBin('bin-no-tools');

    const result = spawnSync(join(bin, 'bash'), [script, dir], {
      encoding: 'utf8',
      env: { PATH: bin, HOME: tmpRoot },
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/cần gitleaks hoặc docker/);
  });

  it('SPEC-4/AC-15 có gitleaks cài sẵn thì gọi `gitleaks git` với --exit-code 1 và .gitleaks.toml, và giữ nguyên exit code của nó', () => {
    const dir = makeRepo('native');
    commitFile(dir, 'README.md', 'sạch\n', 'commit sạch');
    const bin = minimalBin('bin-fake-gitleaks');
    const argsFile = join(tmpRoot, 'gitleaks-args.txt');
    const fake = join(bin, 'gitleaks');
    writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do echo "$a"; done > "${argsFile}"\nexit 7\n`);
    chmodSync(fake, 0o755);

    const result = spawnSync(join(bin, 'bash'), [script, dir], {
      encoding: 'utf8',
      env: { PATH: bin, HOME: tmpRoot },
    });

    const args = readFileSync(argsFile, 'utf8').trim().split('\n');
    const configIdx = args.indexOf('--config');
    const exitCodeIdx = args.indexOf('--exit-code');
    expect(result.status).toBe(7);
    expect(args[0]).toBe('git');
    expect(args[exitCodeIdx + 1]).toBe('1');
    expect(resolve(args[configIdx + 1])).toBe(resolve(dirname(script), '../../.gitleaks.toml'));
    expect(args[args.length - 1]).toBe(dir);
  });

  it('SPEC-4/AC-15 đối số không phải repo git thì bước quét lỗi exit 2 với thông báo rõ', () => {
    const notRepo = join(tmpRoot, 'not-a-repo');
    mkdirSync(notRepo);

    const result = scan(notRepo);

    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/không phải repo git/);
  });
});
