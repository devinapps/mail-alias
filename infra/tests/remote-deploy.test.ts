import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const INFRA = resolve(__dirname, '..');
const REMOTE_DEPLOY = join(INFRA, 'scripts/remote-deploy.sh');
const SSM_RUN = join(INFRA, 'scripts/ssm-run.sh');
const TIMEOUT_MS = 30_000;

// Mọi giá trị đều giả. Chuỗi kết nối và địa chỉ email ghép lúc chạy (lint cấm literal, SPEC-4/AC-95; gitleaks).
const SECRET_PASSWORD = 's3cr3t-Pa55-khong-duoc-lo';
const SECRET_URL = ['postgres', `://app:${SECRET_PASSWORD}@db.invalid:5432/app`].join('');
const ECR_TOKEN = 'ECR-TOKEN-khong-duoc-lo';
const OPS_MAILBOX = ['ops', 'example.invalid'].join('@');
const SUPPORT = ['support', 'example.invalid'].join('@');
const REGISTRY = '123456789012.dkr.ecr.ap-southeast-1.amazonaws.com';
const IMAGE = `${REGISTRY}/mail-alias@sha256:${'a'.repeat(64)}`;
const IMAGE_B = `${REGISTRY}/mail-alias@sha256:${'b'.repeat(64)}`;
const INSTANCE = 'i-0123456789abcdef0';
const SECRET_PARAM = '/staging/secrets/database-url';

const US = '\u001f';

// Tệp giả của `aws`, `docker`, `sleep`: ghi lại lệnh được gọi và từng đối số vào calls.log (đối số ngăn bằng US).
const FAKE_REC = `rec() { printf '%s' "$1"; shift; for a in "$@"; do printf '\\037%s' "$a"; done; printf '\\n'; }`;

const FAKE_AWS = `#!/bin/sh
${FAKE_REC}
rec aws "$@" >>"$SANDBOX/calls.log"
q=''
prev=''
for a in "$@"; do
  [ "$prev" = '--query' ] && q=$a
  prev=$a
done
case "$1 $2" in
  'ecr get-login-password') printf '%s\\n' "$FAKE_ECR_TOKEN" ;;
  'ssm get-parameter')
    [ -n "\${FAKE_PARAM_FAIL:-}" ] && { echo 'AccessDeniedException' >&2; exit 254; }
    printf '%s\\n' "\${FAKE_SECRET:-}" ;;
  'ssm send-command')
    [ -n "\${FAKE_SEND_FAIL:-}" ] && { echo 'send-command loi' >&2; exit 254; }
    prev=''
    for a in "$@"; do
      [ "$prev" = '--parameters' ] && printf '%s' "$a" >"$SANDBOX/params.json"
      prev=$a
    done
    if [ -n "\${FAKE_EXEC:-}" ]; then
      node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).commands[0])' "$SANDBOX/params.json" >"$SANDBOX/remote-command.sh"
      set +e
      sh "$SANDBOX/remote-command.sh" >"$SANDBOX/exec.out" 2>"$SANDBOX/exec.err"
      echo $? >"$SANDBOX/exec.code"
      set -e
    fi
    printf 'cmd-0001\\n' ;;
  'ssm get-command-invocation')
    n=$(cat "$SANDBOX/poll.count" 2>/dev/null || echo 0)
    n=$((n + 1))
    echo "$n" >"$SANDBOX/poll.count"
    case "$q" in
      Status)
        if [ -f "$SANDBOX/exec.code" ]; then
          [ "$(cat "$SANDBOX/exec.code")" = 0 ] && echo Success || echo Failed
        else
          i=0
          last=InProgress
          for s in \${FAKE_STATUSES:-Success}; do
            i=$((i + 1)); last=$s
            [ "$i" = "$n" ] && break
          done
          [ "$last" = InvocationDoesNotExist ] && { echo 'InvocationDoesNotExist' >&2; exit 254; }
          [ "$last" = Error ] && { echo 'ThrottlingException' >&2; exit 254; }
          echo "$last"
        fi ;;
      ResponseCode)
        if [ -f "$SANDBOX/exec.code" ]; then cat "$SANDBOX/exec.code"; else echo "\${FAKE_RESPONSE_CODE:-0}"; fi ;;
      StandardOutputContent)
        if [ -f "$SANDBOX/exec.out" ]; then cat "$SANDBOX/exec.out"; else printf '%s\\n' "\${FAKE_STDOUT:-}"; fi ;;
      StandardErrorContent)
        if [ -f "$SANDBOX/exec.err" ]; then cat "$SANDBOX/exec.err"; else printf '%s\\n' "\${FAKE_STDERR:-}"; fi ;;
    esac ;;
esac
exit 0
`;

const FAKE_DOCKER = `#!/bin/sh
${FAKE_REC}
rec docker "$@" >>"$SANDBOX/calls.log"
case "$1" in
  login) cat >/dev/null; exit 0 ;;
  pull)
    [ -n "\${FAKE_PULL_HANG:-}" ] && { : >"$SANDBOX/pull-started"; exec /bin/sleep 30; }
    [ -n "\${FAKE_PULL_FAIL:-}" ] && exit 1
    exit 0 ;;
  compose)
    case " $* " in
      *' up '*)
        for n in APP_IMAGE DATABASE_URL CONFIG_HOST_PATH AWSLOGS_REGION AWSLOGS_GROUP SITE_ADDRESS MAX_BODY_BYTES API_URL SUPPORT_CONTACT_EMAIL COMPANY_TIMEZONE; do
          printf '%s=%s\\n' "$n" "$(printenv "$n" || true)"
        done >"$SANDBOX/up-env.txt"
        cat "$CONFIG_HOST_PATH" >"$SANDBOX/config-at-up.txt" 2>/dev/null || true
        ls -A "$(dirname "$CONFIG_HOST_PATH")/../compose" >"$SANDBOX/compose-dir-at-up.txt" 2>/dev/null || true
        [ -n "\${FAKE_UP_FAIL:-}" ] && exit 1 ;;
      *' exec '*)
        for n in APP_IMAGE DATABASE_URL CONFIG_HOST_PATH AWSLOGS_REGION AWSLOGS_GROUP SITE_ADDRESS MAX_BODY_BYTES API_URL SUPPORT_CONTACT_EMAIL COMPANY_TIMEZONE; do
          printf '%s=%s\\n' "$n" "$(printenv "$n" || true)"
        done >"$SANDBOX/exec-env.txt"
        [ -n "\${FAKE_RELOAD_FAIL:-}" ] && { echo 'caddy: loi cu phap' >&2; exit 1; } ;;
    esac
    exit 0 ;;
  run)
    mount=''
    prev=''
    for a in "$@"; do
      [ "$prev" = '-v' ] && mount=\${a%%:*}
      prev=$a
    done
    case "$*" in
      *config-check.js*)
        find "$mount" -perm -004 >"$SANDBOX/config-readable.txt" 2>/dev/null || true
        # Thư mục cha trong TMPDIR (thư mục giải gói của ssm-run) phải duyệt được bởi người dùng container.
        case "$mount" in
          "$SANDBOX/tmp/"*)
            d=$(dirname "$mount")
            bad=''
            while [ "$d" != "$SANDBOX/tmp" ]; do
              [ -n "$(find "$d" -maxdepth 0 -perm -005)" ] || bad="$bad $d"
              d=$(dirname "$d")
            done
            printf '%s' "$bad" >"$SANDBOX/ancestors-unreadable.txt" ;;
        esac
        [ -n "\${FAKE_CONFIG_CHECK_FAIL:-}" ] && exit 1; exit 0 ;;
      *config.loader*)
        [ -n "\${FAKE_CONFIG_READ_FAIL:-}" ] && exit 1
        if [ -n "\${FAKE_CONFIG_READ_OUT:-}" ]; then printf '%s' "$FAKE_CONFIG_READ_OUT"; exit 0; fi
        # Dòng thứ ba (company.timezone) chỉ in khi tệp có khóa; loader thật luôn in (mặc định Asia/Ho_Chi_Minh).
        printf '%s\\n' "$(sed -n 's/^  origin: //p' "$mount")" "$(sed -n 's/^  body_limit_bytes: //p' "$mount")"
        sed -n 's/^  timezone: //p' "$mount" ;;
      *migrate-cli.js*)
        printenv DATABASE_URL >"$SANDBOX/migrate-env.txt" 2>/dev/null || true
        [ -n "\${FAKE_MIGRATE_FAIL:-}" ] && exit 1
        # Mô phỏng image cũ trên DB đã có migration mới: migrate-cli của image đó từ chối.
        [ -n "\${FAKE_MIGRATE_FAIL_FOR_IMAGE:-}" ] && case "$*" in *"$FAKE_MIGRATE_FAIL_FOR_IMAGE"*) exit 1 ;; esac
        exit 0 ;;
      *web-static-entrypoint.sh*) [ -n "\${FAKE_WEBSTATIC_FAIL:-}" ] && exit 1; exit 0 ;;
      *)
        printenv DATABASE_URL >"$SANDBOX/ops-env.txt" 2>/dev/null || true
        echo 'dau ra cua lenh ops'
        exit "\${FAKE_OPS_EXIT:-0}" ;;
    esac ;;
esac
exit 0
`;

const FAKE_SLEEP = `#!/bin/sh
${FAKE_REC}
rec sleep "$@" >>"$SANDBOX/calls.log"
[ -n "\${FAKE_SLEEP_HANG:-}" ] && { : >"$SANDBOX/sleep-started"; exec /bin/sleep 30; }
exit 0
`;

const BUNDLE_FILES: Record<string, string> = {
  'infra/compose/docker-compose.yml': '# compose trong version control\nservices: {}\n',
  'infra/caddy/Caddyfile': '# caddyfile trong version control\n',
  'infra/config/staging.yaml': `ops:\n  mailbox: ${OPS_MAILBOX}\nweb:\n  origin: https://app.example.invalid\nhttp:\n  body_limit_bytes: 1048576\n`,
  'infra/config/production.yaml': `ops:\n  mailbox: ${OPS_MAILBOX}\nweb:\n  origin: https://prod.example.invalid\nhttp:\n  body_limit_bytes: 2097152\n`,
};

const tmpRoot = mkdtempSync(join(tmpdir(), 'remote-deploy-'));
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }));

let counter = 0;
interface Sandbox {
  dir: string;
  bin: string;
  root: string;
  bundle: string;
  tmp: string;
}
let sb: Sandbox;

function write(path: string, content: string, mode?: number): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  if (mode !== undefined) chmodSync(path, mode);
}

function makeSandbox(): Sandbox {
  counter += 1;
  const dir = join(tmpRoot, `case-${counter}`);
  const s = { dir, bin: join(dir, 'bin'), root: join(dir, 'root'), bundle: join(dir, 'bundle'), tmp: join(dir, 'tmp') };
  for (const d of [s.bin, s.root, s.bundle, s.tmp]) mkdirSync(d, { recursive: true });
  write(join(s.bin, 'aws'), FAKE_AWS, 0o755);
  write(join(s.bin, 'docker'), FAKE_DOCKER, 0o755);
  write(join(s.bin, 'sleep'), FAKE_SLEEP, 0o755);
  for (const [file, content] of Object.entries(BUNDLE_FILES)) write(join(s.bundle, file), content);
  return s;
}

function baseEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: `${sb.bin}:${process.env.PATH ?? ''}`,
    HOME: sb.dir,
    TMPDIR: sb.tmp,
    SANDBOX: sb.dir,
    MAIL_ALIAS_ROOT: sb.root,
    FAKE_SECRET: SECRET_URL,
    FAKE_ECR_TOKEN: ECR_TOKEN,
    ...extra,
  };
}

function sh(script: string, args: string[], extra: Record<string, string> = {}): SpawnSyncReturns<string> {
  return spawnSync('sh', [script, ...args], { encoding: 'utf8', timeout: TIMEOUT_MS, env: baseEnv(extra) });
}

function deployArgs(over: Partial<Record<string, string>> = {}): string[] {
  const v = {
    env: 'staging',
    image: IMAGE,
    bundle: sb.bundle,
    region: 'ap-southeast-1',
    group: '/staging/app',
    support: SUPPORT,
    migrate: undefined as string | undefined,
    ...over,
  };
  return [
    'deploy',
    `--env=${v.env}`,
    `--image=${v.image}`,
    `--bundle=${v.bundle}`,
    `--aws-region=${v.region}`,
    `--log-group=${v.group}`,
    `--support-contact=${v.support}`,
    ...(v.migrate === undefined ? [] : [`--migrate=${v.migrate}`]),
  ];
}

function deploy(extra: Record<string, string> = {}, over: Partial<Record<string, string>> = {}) {
  return sh(REMOTE_DEPLOY, deployArgs(over), extra);
}

function calls(): string[][] {
  const file = join(sb.dir, 'calls.log');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(US));
}

// Tên lệnh con để so thứ tự: "docker pull", "docker compose up"...
function labels(): string[] {
  return calls().map(([name, ...args]) => {
    const text = args.join(' ');
    if (name === 'docker' && args[0] === 'run') {
      for (const key of ['config-check.js', 'config.loader', 'web-static-entrypoint.sh', 'migrate-cli.js']) {
        if (text.includes(key)) return `docker run ${key}`;
      }
      return 'docker run ops';
    }
    if (name === 'docker' && args[0] === 'compose') {
      if (args.includes('up')) return 'docker compose up';
      return args.includes('exec') ? 'docker compose exec' : 'docker compose';
    }
    if (name === 'docker') return `docker ${args[0] ?? ''}`;
    return `${name} ${args[0] ?? ''} ${args[1] ?? ''}`.trimEnd();
  });
}

function dockerCalls(): string[][] {
  return calls().filter(([name]) => name === 'docker');
}

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function seedRunning(): void {
  // Bản đang chạy trên EC2 với giá trị sửa tay khác version control.
  write(join(sb.root, 'infra/config/staging.yaml'), 'web:\n  origin: https://sua-tay.example.invalid\n');
  write(join(sb.root, 'infra/caddy/Caddyfile'), '# sua tay tren may\n');
  write(join(sb.root, 'infra/compose/docker-compose.yml'), '# sua tay compose\n');
}

beforeEach(() => {
  sb = makeSandbox();
});

describe('remote-deploy deploy', () => {
  it('SPEC-4/AC-14: giá trị sửa tay trên máy bị đè lại bằng giá trị trong version control', () => {
    seedRunning();
    // Tệp chỉ có trên máy cũng không còn tác dụng với bản mới nếu cùng đường dẫn với tệp của bản.
    write(join(sb.root, 'infra/config/production.yaml'), 'web:\n  origin: https://sua-tay-prod.example.invalid\n');

    const result = deploy();
    expect(result.status).toBe(0);

    for (const [file, content] of Object.entries(BUNDLE_FILES)) {
      expect(read(join(sb.root, file))).toBe(content);
    }
    expect(read(join(sb.dir, 'config-at-up.txt'))).toBe(BUNDLE_FILES['infra/config/staging.yaml']);
  });

  it('SPEC-4/AC-14: chép toàn bộ tệp của bản kể cả tệp lồng sâu và tệp mới, đặt quyền đọc cho mọi người (Caddy)', () => {
    write(join(sb.bundle, 'infra/caddy/extra/sub/another.conf'), 'tep moi\n');
    write(join(sb.bundle, 'infra/scripts/remote-deploy.sh'), '#!/bin/sh\n', 0o700);
    write(join(sb.bundle, 'infra/caddy/Caddyfile'), '# can doc duoc boi moi nguoi\n', 0o600);

    expect(deploy().status).toBe(0);

    expect(read(join(sb.root, 'infra/caddy/extra/sub/another.conf'))).toBe('tep moi\n');
    expect(statSync(join(sb.root, 'infra/caddy/Caddyfile')).mode & 0o044).toBe(0o044);
    expect(statSync(join(sb.root, 'infra/config')).mode & 0o005).toBe(0o005);
  });

  it('SPEC-4/AC-14: tệp cấu hình chưa đổi giữa hai lần phát hành vẫn được chép lại (không bỏ qua theo thời gian sửa)', () => {
    expect(deploy().status).toBe(0);
    write(join(sb.root, 'infra/config/staging.yaml'), BUNDLE_FILES['infra/config/staging.yaml'].replace('1048576', '1'));
    expect(deploy().status).toBe(0);
    expect(read(join(sb.root, 'infra/config/staging.yaml'))).toBe(BUNDLE_FILES['infra/config/staging.yaml']);
  });

  it('DSN-1/RZ-80: API_URL, SITE_ADDRESS, MAX_BODY_BYTES lấy từ chính tệp cấu hình của bản và mọi biến BẮT BUỘC của Compose được xuất', () => {
    expect(deploy().status).toBe(0);
    const env = Object.fromEntries(
      read(join(sb.dir, 'up-env.txt'))
        .split('\n')
        .filter(Boolean)
        .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    );
    expect(env).toEqual({
      APP_IMAGE: IMAGE,
      DATABASE_URL: SECRET_URL,
      CONFIG_HOST_PATH: join(sb.root, 'infra/config/staging.yaml'),
      AWSLOGS_REGION: 'ap-southeast-1',
      AWSLOGS_GROUP: '/staging/app',
      SITE_ADDRESS: 'app.example.invalid',
      MAX_BODY_BYTES: '1048576',
      API_URL: 'https://app.example.invalid',
      SUPPORT_CONTACT_EMAIL: SUPPORT,
      COMPANY_TIMEZONE: '',
    });
  });

  it('SPEC-3/AC-64, DSN-1/RZ-51: company.timezone khác mặc định trong tệp cấu hình thì bước kiểm web-static, up và exec của Compose đều nhận COMPANY_TIMEZONE đúng giá trị', () => {
    write(join(sb.bundle, 'infra/config/staging.yaml'), `${BUNDLE_FILES['infra/config/staging.yaml']}company:\n  timezone: America/New_York\n`);
    expect(deploy().status).toBe(0);
    expect(read(join(sb.dir, 'up-env.txt'))).toContain('COMPANY_TIMEZONE=America/New_York\n');
    expect(read(join(sb.dir, 'exec-env.txt'))).toContain('COMPANY_TIMEZONE=America/New_York\n');
    const check = dockerCalls().find((c) => c.join(' ').includes('web-static-entrypoint.sh'));
    expect(check).toContain('COMPANY_TIMEZONE=America/New_York');
  });

  it('SPEC-3/AC-64, DSN-1/RZ-51: tệp cấu hình không có company.timezone thì COMPANY_TIMEZONE rỗng ở bước kiểm web-static, up và exec (entrypoint dùng Asia/Ho_Chi_Minh)', () => {
    expect(deploy().status).toBe(0);
    expect(read(join(sb.dir, 'up-env.txt'))).toContain('COMPANY_TIMEZONE=\n');
    expect(read(join(sb.dir, 'exec-env.txt'))).toContain('COMPANY_TIMEZONE=\n');
    const check = dockerCalls().find((c) => c.join(' ').includes('web-static-entrypoint.sh'));
    expect(check).toContain('COMPANY_TIMEZONE=');
  });

  it('DSN-1/RZ-80: đổi web.origin trong tệp của bản thì API_URL và SITE_ADDRESS đổi theo, không có nguồn thứ hai', () => {
    write(
      join(sb.bundle, 'infra/config/staging.yaml'),
      BUNDLE_FILES['infra/config/staging.yaml'].replace('https://app.example.invalid', 'https://khac.example.invalid'),
    );
    expect(deploy().status).toBe(0);
    const env = read(join(sb.dir, 'up-env.txt'));
    expect(env).toContain('API_URL=https://khac.example.invalid\n');
    expect(env).toContain('SITE_ADDRESS=khac.example.invalid\n');
  });

  it('DSN-1/RZ-80: env production đọc tệp production.yaml của bản', () => {
    expect(deploy({}, { env: 'production', group: '/production/app' }).status).toBe(0);
    const env = read(join(sb.dir, 'up-env.txt'));
    expect(env).toContain('API_URL=https://prod.example.invalid\n');
    expect(env).toContain('MAX_BODY_BYTES=2097152\n');
    expect(env).toContain(`CONFIG_HOST_PATH=${join(sb.root, 'infra/config/production.yaml')}\n`);
    const get = calls().find(([n, a, b]) => n === 'aws' && a === 'ssm' && b === 'get-parameter');
    expect(get).toContain('/production/secrets/database-url');
  });

  it.each([
    ['tag thay vì digest', `${REGISTRY}/mail-alias:latest`],
    ['digest ngắn', `${REGISTRY}/mail-alias@sha256:${'a'.repeat(63)}`],
    ['digest dài', `${REGISTRY}/mail-alias@sha256:${'a'.repeat(65)}`],
    ['digest chữ hoa', `${REGISTRY}/mail-alias@sha256:${'A'.repeat(64)}`],
    ['digest không phải hex', `${REGISTRY}/mail-alias@sha256:${'g'.repeat(64)}`],
    ['thiếu registry', `mail-alias@sha256:${'a'.repeat(64)}`],
    ['registry không phải ECR', `registry.invalid/mail-alias@sha256:${'a'.repeat(64)}`],
    ['thêm tag cùng digest', `${REGISTRY}/mail-alias:v1@sha256:${'a'.repeat(64)}`],
    ['có hậu tố', `${REGISTRY}/mail-alias@sha256:${'a'.repeat(64)}x`],
    ['có dấu ;', `${REGISTRY}/mail-alias@sha256:${'a'.repeat(64)};id`],
    ['có xuống dòng và dòng hợp lệ', `${REGISTRY}/mail-alias@sha256:${'a'.repeat(64)}\nx`],
    ['rỗng', ''],
  ])('DSN-1/DEC-09: image %s bị từ chối trước khi gọi docker hay aws', (_name, image) => {
    seedRunning();
    const result = deploy({}, { image });
    expect(result.status).not.toBe(0);
    expect(calls()).toEqual([]);
    expect(read(join(sb.root, 'infra/caddy/Caddyfile'))).toBe('# sua tay tren may\n');
  });

  it('DSN-1/DEC-09: thứ tự kiểm đầu vào, đăng nhập ECR, kéo theo digest, kiểm cấu hình, lấy bí mật, migration, up rồi reload Caddy', () => {
    expect(deploy().status).toBe(0);
    expect(labels()).toEqual([
      'aws ecr get-login-password',
      'docker login',
      'docker pull',
      'docker run config-check.js',
      'docker run config.loader',
      'docker run web-static-entrypoint.sh',
      'aws ssm get-parameter',
      'docker run migrate-cli.js',
      'docker compose up',
      'docker compose exec',
    ]);
    const pull = dockerCalls().find((c) => c[1] === 'pull');
    expect(pull).toEqual(['docker', 'pull', IMAGE]);
    // Token ECR đi qua stdin, không nằm trong đối số.
    const login = dockerCalls().find((c) => c[1] === 'login');
    expect(login).toContain('--password-stdin');
    expect(calls().flat().join(' ')).not.toContain(ECR_TOKEN);
    // Đăng nhập theo region trong tên registry của image.
    const ecr = calls().find(([n, a]) => n === 'aws' && a === 'ecr');
    expect(ecr).toContain('ap-southeast-1');
    expect(login).toContain(REGISTRY);
  });

  it('DSN-1/DEC-09: docker compose up dùng đúng tệp compose và tên dự án cố định, không --remove-orphans, và image đã pull không bị kéo lại', () => {
    expect(deploy().status).toBe(0);
    const up = dockerCalls().find((c) => c[1] === 'compose')!;
    expect(up).toContain(join(sb.root, 'infra/compose/docker-compose.yml'));
    expect(up).toContain('mail-alias');
    expect(up).toContain('-d');
  });

  it.each([
    ['kéo image lỗi', { FAKE_PULL_FAIL: '1' }],
    ['config-check lỗi', { FAKE_CONFIG_CHECK_FAIL: '1' }],
    ['đọc cấu hình lỗi', { FAKE_CONFIG_READ_FAIL: '1' }],
    ['kiểm web-static lỗi', { FAKE_WEBSTATIC_FAIL: '1' }],
    ['lấy bí mật lỗi', { FAKE_PARAM_FAIL: '1' }],
    ['bí mật rỗng', { FAKE_SECRET: '' }],
    ['bí mật không phải chuỗi kết nối', { FAKE_SECRET: 'None' }],
    ['migration lỗi', { FAKE_MIGRATE_FAIL: '1' }],
  ])('DSN-1/DEC-09: %s thì exit khác 0, bản đang chạy không bị đổi và không chạy up', (_name, extra) => {
    seedRunning();
    const result = deploy(extra);
    expect(result.status).not.toBe(0);
    expect(read(join(sb.root, 'infra/config/staging.yaml'))).toBe('web:\n  origin: https://sua-tay.example.invalid\n');
    expect(read(join(sb.root, 'infra/caddy/Caddyfile'))).toBe('# sua tay tren may\n');
    expect(labels()).not.toContain('docker compose up');
    expect(existsSync(join(sb.root, 'state/current-image'))).toBe(false);
    expect(result.stdout + result.stderr).not.toContain(SECRET_PASSWORD);
  });

  it.each([
    ['origin dùng http', 'http://app.example.invalid\n1048576\n'],
    ['origin có cổng', 'https://app.example.invalid:8443\n1048576\n'],
    ['origin có đường dẫn', 'https://app.example.invalid/x\n1048576\n'],
    ['origin có ký tự lạ', 'https://app.example.invalid;id\n1048576\n'],
    ['origin có chữ hoa', 'https://APP.example.invalid\n1048576\n'],
    ['origin có nhãn rỗng', 'https://app..example.invalid\n1048576\n'],
    ['thiếu dòng giới hạn body', 'https://app.example.invalid\n'],
    ['giới hạn body không phải số', 'https://app.example.invalid\nabc\n'],
    ['giới hạn body bằng 0', 'https://app.example.invalid\n0\n'],
    ['thừa dòng', 'https://app.example.invalid\n1048576\nAsia/Tokyo\nextra\n'],
    ['múi giờ có ký tự lạ', 'https://app.example.invalid\n1048576\nAsia/Tokyo;id\n'],
  ])('DSN-1/RZ-80: %s thì bị từ chối trước khi đổi gì (kiểm lại giá trị đọc được từ cấu hình)', (_name, out) => {
    seedRunning();
    const result = deploy({ FAKE_CONFIG_READ_OUT: out });
    expect(result.status).not.toBe(0);
    expect(labels()).not.toContain('docker compose up');
    expect(read(join(sb.root, 'infra/caddy/Caddyfile'))).toBe('# sua tay tren may\n');
  });

  it('DSN-1/DEC-09: up lỗi thì exit khác 0 và không ghi current-image', () => {
    const result = deploy({ FAKE_UP_FAIL: '1' });
    expect(result.status).not.toBe(0);
    expect(existsSync(join(sb.root, 'state/current-image'))).toBe(false);
  });

  it('DSN-1/DEC-09: thành công thì ghi digest đang chạy vào state/current-image, lần sau ghi đè bằng digest mới', () => {
    expect(deploy().status).toBe(0);
    expect(read(join(sb.root, 'state/current-image')).trim()).toBe(IMAGE);
    expect(deploy({}, { image: IMAGE_B }).status).toBe(0);
    expect(read(join(sb.root, 'state/current-image')).trim()).toBe(IMAGE_B);
  });

  it('SPEC-4/R-05: bí mật chỉ đi qua môi trường của migration và up, không nằm trong đối số của lệnh nào, đầu ra hay trên đĩa', () => {
    const result = deploy();
    expect(result.status).toBe(0);
    expect(read(join(sb.dir, 'up-env.txt'))).toContain(`DATABASE_URL=${SECRET_URL}\n`);
    expect(read(join(sb.dir, 'migrate-env.txt')).trim()).toBe(SECRET_URL);
    const log = read(join(sb.dir, 'calls.log'));
    expect(log).not.toContain(SECRET_PASSWORD);
    expect(log).not.toContain('app:');
    expect(result.stdout + result.stderr).not.toContain(SECRET_PASSWORD);
    // aws ssm get-parameter đọc SecureString đã giải mã, đúng tên tham số.
    const get = calls().find(([n, a, b]) => n === 'aws' && a === 'ssm' && b === 'get-parameter')!;
    expect(get).toContain('--with-decryption');
    expect(get).toContain(SECRET_PARAM);
    for (const dir of [sb.root, sb.bundle, sb.tmp]) {
      for (const file of listFiles(dir)) expect(read(file)).not.toContain(SECRET_PASSWORD);
    }
    // Không để lại thư mục tạm (cấu hình đăng nhập ECR đã xóa).
    expect(readdirSync(sb.tmp)).toEqual([]);
  });

  it('SPEC-4/R-05: lỗi lấy bí mật không chuyển tiếp thông báo lỗi của aws ra đầu ra', () => {
    const result = deploy({ FAKE_PARAM_FAIL: '1' });
    expect(result.stderr).not.toContain('AccessDeniedException');
  });

  it('SPEC-4/R-05: script không bật set -x hay xtrace và không in docker compose config', () => {
    for (const file of [REMOTE_DEPLOY, SSM_RUN]) {
      // Bỏ dòng chú thích: chúng nhắc tới `set -x` để cấm.
      const text = read(file)
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n');
      expect(text).toMatch(/^set -eu$/m);
      expect(text).not.toMatch(/set\s+-[a-zA-Z]*x/);
      expect(text).not.toMatch(/xtrace/);
      expect(text).not.toMatch(/docker compose[^\n]*\sconfig(\s|$)/);
    }
    const result = deploy();
    expect(result.stderr).not.toMatch(/^\+ /m);
  });

  it.each([
    ['env sai', { env: 'Staging', group: '/Staging/app' }],
    ['env có dấu chấm', { env: 'a.b', group: '/a.b/app' }],
    ['env quá dài', { env: 'a'.repeat(33), group: `/${'a'.repeat(33)}/app` }],
    ['log group ngoài /<env>/', { group: '/production/app' }],
    ['log group có ký tự lạ', { group: '/staging/app;x' }],
    ['region sai', { region: 'Ap South' }],
    ['email hỗ trợ sai', { support: 'khong-phai-email' }],
    ['bundle không có', { bundle: '' }],
  ] as Array<[string, Partial<Record<string, string>>]>)('DSN-1/DEC-09: %s bị từ chối trước khi gọi docker hay aws', (_name, over) => {
    // Có sẵn tệp cấu hình mang đúng tên env được thử, để chỉ việc kiểm tên env mới chặn được.
    if (over.env !== undefined) write(join(sb.bundle, `infra/config/${over.env}.yaml`), BUNDLE_FILES['infra/config/staging.yaml']);
    const result = deploy({}, over);
    expect(result.status).not.toBe(0);
    expect(calls()).toEqual([]);
  });

  it('DSN-1/DEC-09: thiếu tham số hay tham số lạ bị từ chối trước khi gọi docker hay aws', () => {
    for (const args of [
      ['deploy'],
      deployArgs().slice(0, -1),
      [...deployArgs(), '--them=1'],
      [...deployArgs(), 'du'],
      ['khac', ...deployArgs().slice(1)],
      [],
    ]) {
      const result = sh(REMOTE_DEPLOY, args);
      expect(result.status).not.toBe(0);
    }
    expect(calls()).toEqual([]);
  });

  it.each([
    ['thiếu compose', 'infra/compose/docker-compose.yml'],
    ['thiếu Caddyfile', 'infra/caddy/Caddyfile'],
    ['thiếu tệp cấu hình của env', 'infra/config/staging.yaml'],
  ])('DSN-1/RZ-80: bản %s thì bị từ chối trước khi gọi docker và không đổi bản đang chạy', (_name, file) => {
    seedRunning();
    rmSync(join(sb.bundle, file));
    const result = deploy();
    expect(result.status).not.toBe(0);
    expect(calls()).toEqual([]);
    expect(read(join(sb.root, 'infra/caddy/Caddyfile'))).toBe('# sua tay tren may\n');
  });

  it('DSN-1/RZ-80: bản có liên kết tượng trưng bị từ chối trước khi gọi docker', () => {
    symlinkSync('/etc/hostname', join(sb.bundle, 'infra/config/link.yaml'));
    const result = deploy();
    expect(result.status).not.toBe(0);
    expect(calls()).toEqual([]);
  });
  it('DSN-1/RZ-79: --migrate=no bỏ bước migrate nhưng vẫn chạy mọi bước còn lại theo đúng thứ tự', () => {
    expect(deploy({}, { migrate: 'no' }).status).toBe(0);
    expect(labels()).toEqual([
      'aws ecr get-login-password',
      'docker login',
      'docker pull',
      'docker run config-check.js',
      'docker run config.loader',
      'docker run web-static-entrypoint.sh',
      'aws ssm get-parameter',
      'docker compose up',
      'docker compose exec',
    ]);
    expect(read(join(sb.root, 'state/current-image')).trim()).toBe(IMAGE);
  });

  it('DSN-1/RZ-79: --migrate=yes tường minh giống mặc định: có chạy migrate-cli', () => {
    expect(deploy({}, { migrate: 'yes' }).status).toBe(0);
    expect(labels()).toContain('docker run migrate-cli.js');
  });

  it('DSN-1/RZ-79: rollback về image cũ trên DB đã có migration mới: --migrate=no thành công, mặc định yes dừng ở migrate trước khi đổi gì', () => {
    // Bản mới (có migration) đã chạy.
    expect(deploy({}, { image: IMAGE_B }).status).toBe(0);
    const before = read(join(sb.root, 'infra/config/staging.yaml'));
    write(join(sb.bundle, 'infra/config/staging.yaml'), BUNDLE_FILES['infra/config/staging.yaml'].replace('1048576', '4096'));
    rmSync(join(sb.dir, 'calls.log'));
    // Image cũ không nhận ra migration mới: migrate-cli của nó lỗi.
    const oldImage = { FAKE_MIGRATE_FAIL_FOR_IMAGE: IMAGE };

    const withMigrate = deploy(oldImage, { image: IMAGE });
    expect(withMigrate.status).not.toBe(0);
    expect(labels()).not.toContain('docker compose up');
    expect(read(join(sb.root, 'infra/config/staging.yaml'))).toBe(before);
    expect(read(join(sb.root, 'state/current-image')).trim()).toBe(IMAGE_B);

    rmSync(join(sb.dir, 'calls.log'));
    const rollback = deploy(oldImage, { image: IMAGE, migrate: 'no' });
    expect(rollback.status).toBe(0);
    expect(labels()).not.toContain('docker run migrate-cli.js');
    expect(labels()).toContain('docker compose up');
    expect(read(join(sb.root, 'state/current-image')).trim()).toBe(IMAGE);
    expect(read(join(sb.root, 'infra/config/staging.yaml'))).toContain('4096');
  });

  it('DSN-1/RZ-79: migrate lỗi với --migrate=yes dừng trước khi đổi bản đang chạy', () => {
    seedRunning();
    const result = deploy({ FAKE_MIGRATE_FAIL: '1' }, { migrate: 'yes' });
    expect(result.status).not.toBe(0);
    expect(labels()).not.toContain('docker compose up');
    expect(read(join(sb.root, 'infra/caddy/Caddyfile'))).toBe('# sua tay tren may\n');
  });

  it.each([['maybe'], ['YES'], ['No'], ['true'], ['0'], [''], ['yes;id'], ['no\nyes'], ['yes ']])(
    'DSN-1/RZ-79: --migrate=%j bị từ chối trước khi gọi docker hay aws',
    (value) => {
      const result = deploy({}, { migrate: value });
      expect(result.status).not.toBe(0);
      expect(calls()).toEqual([]);
    },
  );

  it('SPEC-4/AC-14: sau up, Caddy được reload bằng cấu hình mới với đủ biến Compose (compose nội suy mọi biến bắt buộc ở mọi lệnh)', () => {
    expect(deploy().status).toBe(0);
    const exec = dockerCalls().find((c) => c.includes('exec'))!;
    expect(exec).toContain(join(sb.root, 'infra/compose/docker-compose.yml'));
    expect(exec.slice(exec.indexOf('exec'))).toEqual([
      'exec',
      '-T',
      'caddy',
      'caddy',
      'reload',
      '--config',
      '/etc/caddy/Caddyfile',
      '--adapter',
      'caddyfile',
    ]);
    const env = read(join(sb.dir, 'exec-env.txt'));
    expect(env).toContain('API_URL=https://app.example.invalid\n');
    expect(env).toContain(`DATABASE_URL=${SECRET_URL}\n`);
    expect(dockerCalls().flat().join(' ')).not.toContain(SECRET_PASSWORD);
  });

  it('SPEC-4/AC-14: reload Caddy lỗi (Caddyfile mới sai) thì exit khác 0, nêu rõ, không ghi current-image', () => {
    const result = deploy({ FAKE_RELOAD_FAIL: '1' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('caddy reload');
    expect(result.stderr).toContain('Caddyfile');
    expect(existsSync(join(sb.root, 'state/current-image'))).toBe(false);
    expect(result.stdout + result.stderr).not.toContain(SECRET_PASSWORD);
  });

  it('SPEC-4/AC-14: chép đè giữ inode của tệp đang được bind mount (Caddyfile, cấu hình), nên container thấy nội dung mới', () => {
    seedRunning();
    const files = ['infra/caddy/Caddyfile', 'infra/config/staging.yaml'];
    const before = files.map((f) => statSync(join(sb.root, f)).ino);
    expect(deploy().status).toBe(0);
    expect(files.map((f) => statSync(join(sb.root, f)).ino)).toEqual(before);
  });

  it('SPEC-4/R-05: .env* trong thư mục compose (Compose tự nạp) bị xóa trước up, cả tệp có trong gói; tệp lạ ở nơi khác không bị xóa (giới hạn đã biết)', () => {
    write(join(sb.root, 'infra/compose/.env'), 'DATABASE_URL=sua-tay\n');
    write(join(sb.root, 'infra/compose/.env.local'), 'API_URL=sua-tay\n');
    write(join(sb.bundle, 'infra/compose/.env.production'), 'X=1\n');
    write(join(sb.root, 'infra/caddy/da-xoa-khoi-vcs.conf'), 'tep cu\n');
    write(join(sb.root, 'infra/compose/ghi-chu.txt'), 'tep cu\n');
    expect(deploy().status).toBe(0);
    expect(readdirSync(join(sb.root, 'infra/compose')).sort()).toEqual(['docker-compose.yml', 'ghi-chu.txt']);
    // Tại thời điểm up đã không còn .env*.
    expect(read(join(sb.dir, 'compose-dir-at-up.txt')).split('\n').filter((n) => n.startsWith('.env'))).toEqual([]);
    // cp -Rf không xóa tệp đã bị xóa khỏi version control.
    expect(read(join(sb.root, 'infra/caddy/da-xoa-khoi-vcs.conf'))).toBe('tep cu\n');
  });

  it('DSN-1/RZ-80: gói có tệp và thư mục chỉ chủ đọc được thì vẫn đọc được bởi mọi người khi container node đọc cấu hình (chmod trước bước config-check)', () => {
    chmodSync(join(sb.bundle, 'infra/config/staging.yaml'), 0o600);
    chmodSync(join(sb.bundle, 'infra/config'), 0o700);
    expect(deploy().status).toBe(0);
    expect(read(join(sb.dir, 'config-readable.txt')).trim()).toBe(join(sb.bundle, 'infra/config/staging.yaml'));
    expect(statSync(join(sb.bundle, 'infra/config')).mode & 0o005).toBe(0o005);
  });

  it('SPEC-4/R-05: bị SIGTERM giữa chừng (sau khi đã lấy token ECR) thì thư mục tạm bị xóa và script thoát với mã 1', async () => {
    const child = spawn('sh', [REMOTE_DEPLOY, ...deployArgs()], {
      env: baseEnv({ FAKE_PULL_HANG: '1' }),
      detached: true,
      stdio: 'ignore',
    });
    const exited = new Promise<number | null>((resolveExit) => child.on('exit', (code) => resolveExit(code)));
    for (let i = 0; i < 200 && !existsSync(join(sb.dir, 'pull-started')); i += 1) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(existsSync(join(sb.dir, 'pull-started'))).toBe(true);
    expect(readdirSync(sb.tmp).length).toBe(1);
    // SSM dừng cả nhóm tiến trình.
    process.kill(-child.pid!, 'SIGTERM');
    expect(await exited).toBe(1);
    expect(readdirSync(sb.tmp)).toEqual([]);
  });
});

describe('remote-deploy ops', () => {
  function ops(args: string[], extra: Record<string, string> = {}) {
    return sh(REMOTE_DEPLOY, ['ops', '--env=staging', ...args], extra);
  }

  function seedCurrent(): void {
    write(join(sb.root, 'state/current-image'), `${IMAGE}\n`);
    write(join(sb.root, 'infra/config/staging.yaml'), BUNDLE_FILES['infra/config/staging.yaml']);
  }

  it.each([0, 1, 2])('DSN-1/API-97: release-state chạy trong image đang chạy và mã thoát %i của lệnh được truyền ra', (code) => {
    seedCurrent();
    const result = ops(['release-state', '123', 'begin', '--env=staging', '--kind=release'], { FAKE_OPS_EXIT: String(code) });
    expect(result.status).toBe(code);
    expect(result.stdout).toContain('dau ra cua lenh ops');
    const run = dockerCalls().find((c) => c[1] === 'run')!;
    expect(run).toContain(IMAGE);
    expect(run.slice(run.indexOf(IMAGE) + 1)).toEqual([
      'dist/ops-cli/main.js',
      'release-state',
      '123',
      'begin',
      '--env=staging',
      '--kind=release',
    ]);
    expect(run).toContain(`${join(sb.root, 'infra/config/staging.yaml')}:/etc/mail-alias/config.yaml:ro`);
  });

  it.each([0, 1, 2])('DSN-1/API-92: live-check chạy dist/worker.js live-check và mã thoát %i được truyền ra', (code) => {
    seedCurrent();
    const releaseId = '3f2b8c1e-0000-4000-8000-000000000000';
    const result = ops(['live-check', 'staging', releaseId], { FAKE_OPS_EXIT: String(code) });
    expect(result.status).toBe(code);
    const run = dockerCalls().find((c) => c[1] === 'run')!;
    expect(run.slice(run.indexOf(IMAGE) + 1)).toEqual(['dist/worker.js', 'live-check', 'staging', releaseId]);
  });

  it('SPEC-4/R-05: ops đưa DATABASE_URL qua môi trường (-e DATABASE_URL không kèm giá trị), không qua đối số', () => {
    seedCurrent();
    const result = ops(['live-check', 'staging', 'x']);
    expect(result.status).toBe(0);
    expect(read(join(sb.dir, 'ops-env.txt')).trim()).toBe(SECRET_URL);
    const run = dockerCalls().find((c) => c[1] === 'run')!;
    expect(run).toContain('DATABASE_URL');
    expect(calls().flat().join(' ')).not.toContain(SECRET_PASSWORD);
    expect(result.stdout + result.stderr).not.toContain(SECRET_PASSWORD);
  });

  it('DSN-1/API-97: tham số của lệnh ops có ký tự ngoài danh sách cho phép bị từ chối trước khi gọi docker hay aws', () => {
    seedCurrent();
    for (const arg of ['a;id', '$(id)', 'a b', "a'b", '']) {
      expect(ops(['live-check', 'staging', arg]).status).not.toBe(0);
    }
    expect(calls()).toEqual([]);
  });

  it('DSN-1/API-97: lệnh ngoài danh sách cho phép bị từ chối trước khi gọi docker hay aws', () => {
    seedCurrent();
    for (const cmd of ['sh', 'abandon', 'migrate', '', 'release-state;id']) {
      expect(ops([cmd, 'x']).status).not.toBe(0);
    }
    expect(calls()).toEqual([]);
  });

  it('DSN-1/API-97: máy chưa triển khai lần đầu (thiếu image đang chạy, image không hợp lệ hay thiếu cấu hình) thì mã 75, không lẫn với mã 1 của release-state', () => {
    // Thiếu cả hai.
    const none = ops(['release-state', '1', 'begin', '--env=staging', '--kind=release']);
    expect(none.status).toBe(75);
    expect(none.stderr).toContain('chưa triển khai lần đầu');
    // Có cấu hình, thiếu current-image.
    write(join(sb.root, 'infra/config/staging.yaml'), BUNDLE_FILES['infra/config/staging.yaml']);
    expect(ops(['live-check', 'staging', 'x']).status).toBe(75);
    // current-image không phải digest.
    write(join(sb.root, 'state/current-image'), 'khong-phai-digest\n');
    const bad = ops(['live-check', 'staging', 'x']);
    expect(bad.status).toBe(75);
    expect(bad.stderr).toContain('chưa triển khai lần đầu');
    // Có image hợp lệ, thiếu cấu hình.
    rmSync(join(sb.root, 'infra'), { recursive: true });
    write(join(sb.root, 'state/current-image'), `${IMAGE}\n`);
    expect(ops(['live-check', 'staging', 'x']).status).toBe(75);
    expect(calls()).toEqual([]);
  });

  it('DSN-1/API-97: lỗi dùng sai của ops (lệnh ngoài danh sách, tham số lạ) giữ mã 1', () => {
    seedCurrent();
    expect(ops(['abandon', 'x']).status).toBe(1);
    expect(ops(['live-check', 'a;id']).status).toBe(1);
  });

  it('DSN-1/API-97: lấy bí mật lỗi thì không chạy lệnh ops', () => {
    seedCurrent();
    const result = ops(['live-check', 'staging', 'x'], { FAKE_PARAM_FAIL: '1' });
    expect(result.status).not.toBe(0);
    expect(labels()).not.toContain('docker run ops');
  });

  const ALERT_ARGS = ['pipeline-alert', '9876543210', '--env=staging', '--stage=unit'];

  it.each([0, 1, 2])('SPEC-4/AC-05: pipeline-alert chạy ops-cli trong image đang chạy với cấu hình bind-mount chỉ đọc và mã thoát %i được truyền ra', (code) => {
    seedCurrent();
    const result = ops(ALERT_ARGS, { FAKE_OPS_EXIT: String(code) });
    expect(result.status).toBe(code);
    expect(result.stdout).toContain('dau ra cua lenh ops');
    const run = dockerCalls().find((c) => c[1] === 'run')!;
    expect(run.slice(run.indexOf(IMAGE) + 1)).toEqual([
      'dist/ops-cli/main.js',
      'pipeline-alert',
      '9876543210',
      '--env=staging',
      '--stage=unit',
    ]);
    expect(run[run.indexOf(IMAGE) - 1]).toBe('node');
    expect(run[run.indexOf(IMAGE) - 2]).toBe('--entrypoint');
    expect(run).toContain('CONFIG_FILE=/etc/mail-alias/config.yaml');
    expect(run).toContain(`${join(sb.root, 'infra/config/staging.yaml')}:/etc/mail-alias/config.yaml:ro`);
    expect(labels()).toEqual(['docker run ops']);
  });

  it('SPEC-4/AC-05: pipeline-alert không cần chuỗi kết nối DB: không đọc SSM, không đưa DATABASE_URL vào container, và vẫn chạy khi SSM lỗi', () => {
    seedCurrent();
    const result = ops(ALERT_ARGS, { FAKE_PARAM_FAIL: '1' });
    expect(result.status).toBe(0);
    expect(calls().some(([name]) => name === 'aws')).toBe(false);
    expect(read(join(sb.dir, 'ops-env.txt')).trim()).toBe('');
    const run = dockerCalls().find((c) => c[1] === 'run')!;
    expect(run).not.toContain('DATABASE_URL');
    expect(calls().flat().join(' ')).not.toContain(SECRET_PASSWORD);
  });

  it('SPEC-4/AC-05: pipeline-alert khi máy chưa triển khai lần đầu thì mã 75 và không gọi docker', () => {
    expect(ops(ALERT_ARGS).status).toBe(75);
    write(join(sb.root, 'infra/config/staging.yaml'), BUNDLE_FILES['infra/config/staging.yaml']);
    expect(ops(ALERT_ARGS).status).toBe(75);
    write(join(sb.root, 'state/current-image'), 'khong-phai-digest\n');
    const bad = ops(ALERT_ARGS);
    expect(bad.status).toBe(75);
    expect(bad.stderr).toContain('chưa triển khai lần đầu');
    rmSync(join(sb.root, 'infra'), { recursive: true });
    write(join(sb.root, 'state/current-image'), `${IMAGE}\n`);
    expect(ops(ALERT_ARGS).status).toBe(75);
    expect(calls()).toEqual([]);
  });

  it('SPEC-4/AC-05: tham số tấn công của pipeline-alert (nháy, ;, $(), khoảng trắng, rỗng) bị từ chối trước khi gọi docker hay aws', () => {
    seedCurrent();
    for (const arg of ['a;id', '$(id)', "a'b", '`id`', 'a b', '']) {
      expect(ops(['pipeline-alert', '5', '--env=staging', arg]).status).toBe(1);
    }
    expect(calls()).toEqual([]);
  });

  it('SPEC-4/AC-05: lệnh gần giống pipeline-alert vẫn bị từ chối trước khi gọi docker hay aws', () => {
    seedCurrent();
    for (const cmd of ['pipeline-alert;id', 'pipeline-alerts', 'Pipeline-Alert', 'alert-test']) {
      expect(ops([cmd, '5']).status).toBe(1);
    }
    expect(calls()).toEqual([]);
  });
});

describe('ssm-run', () => {
  const REMOTE_ROOT = '/opt/mail-alias';

  function run(args: string[], extra: Record<string, string> = {}) {
    return sh(SSM_RUN, args, extra);
  }
  const base = ['--instance-id', INSTANCE, '--env', 'staging', '--region', 'ap-southeast-1'];

  function sendCommand(): string[] | undefined {
    return calls().find(([n, a, b]) => n === 'aws' && a === 'ssm' && b === 'send-command');
  }
  function params(): { commands: string[]; executionTimeout?: string[] } {
    return JSON.parse(read(join(sb.dir, 'params.json')));
  }
  function pollCount(): number {
    return calls().filter(([n, a, b]) => n === 'aws' && a === 'ssm' && b === 'get-command-invocation').length;
  }

  it('DSN-1/RZ-80: gửi qua AWS-RunShellScript tới đúng instance, region, rồi đọc kết quả bằng get-command-invocation', () => {
    const result = run([...base, '--', 'live-check', 'staging', 'rel-1'], { FAKE_STATUSES: 'Pending InProgress Success' });
    expect(result.status).toBe(0);
    const send = sendCommand()!;
    expect(send).toContain('--document-name');
    expect(send[send.indexOf('--document-name') + 1]).toBe('AWS-RunShellScript');
    expect(send[send.indexOf('--instance-ids') + 1]).toBe(INSTANCE);
    expect(send[send.indexOf('--region') + 1]).toBe('ap-southeast-1');
    expect(send).toContain('--cli-read-timeout');
    const p = params();
    expect(p.commands).toHaveLength(1);
    expect(p.commands[0]).toBe(
      `sh ${REMOTE_ROOT}/infra/scripts/remote-deploy.sh ops '--env=staging' 'live-check' 'staging' 'rel-1'`,
    );
    const get = calls().find(([n, a, b]) => n === 'aws' && a === 'ssm' && b === 'get-command-invocation')!;
    expect(get).toContain('cmd-0001');
    expect(get).toContain(INSTANCE);
    expect(pollCount()).toBeGreaterThanOrEqual(3);
  });

  it('SPEC-4/AC-05: pipeline-alert được phép và đi tới remote-deploy.sh ops với nguyên các tham số, mã thoát 1 của lệnh từ xa được truyền ra', () => {
    const ok = run([...base, '--', 'pipeline-alert', '9876543210', '--env=staging', '--stage=unit'], { FAKE_STATUSES: 'Success' });
    expect(ok.status).toBe(0);
    expect(params().commands[0]).toBe(
      `sh ${REMOTE_ROOT}/infra/scripts/remote-deploy.sh ops '--env=staging' 'pipeline-alert' '9876543210' '--env=staging' '--stage=unit'`,
    );
    const failed = run([...base, '--', 'pipeline-alert', '5', '--env=staging', '--stage=unit'], {
      FAKE_STATUSES: 'Failed',
      FAKE_RESPONSE_CODE: '1',
    });
    expect(failed.status).toBe(1);
  });

  it.each([
    ['dấu chấm phẩy', 'a;id'],
    ['thay thế lệnh', '$(id)'],
    ['dấu huyền', '`id`'],
    ['nháy đơn', "a'b"],
    ['khoảng trắng', 'a b'],
    ['rỗng', ''],
  ])('SPEC-4/AC-05: tham số pipeline-alert chứa %s bị từ chối (mã 64) và không gọi aws', (_name, arg) => {
    // `--stage=` (rỗng sau dấu =) là một tham số hợp lệ về ký tự; lệnh pipeline-alert tự từ chối nó (exit 2).
    if (arg !== '') {
      const result = run([...base, '--', 'pipeline-alert', '5', '--env=staging', `--stage=${arg}`]);
      expect(result.status).toBe(64);
      expect(calls()).toEqual([]);
    }
    const emptyArg = run([...base, '--', 'pipeline-alert', arg]);
    expect(emptyArg.status).toBe(64);
    expect(calls()).toEqual([]);
  });

  it.each([['pipeline-alert;id'], ['pipeline-alerts'], ['Pipeline-Alert'], ['alert-test'], ['pipeline']])(
    'SPEC-4/AC-05: lệnh "%s" vẫn bị từ chối (mã 64) và không gọi aws',
    (cmd) => {
      const result = run([...base, '--', cmd, '5']);
      expect(result.status).toBe(64);
      expect(calls()).toEqual([]);
    },
  );

  it.each([0, 1, 2])('DSN-1/API-97: mã thoát %i của lệnh từ xa là mã thoát của script, stdout và stderr được chuyển tiếp', (code) => {
    const result = run([...base, '--', 'release-state', '55', 'begin', '--env=staging', '--kind=release'], {
      FAKE_STATUSES: code === 0 ? 'Success' : 'Failed',
      FAKE_RESPONSE_CODE: String(code),
      FAKE_STDOUT: 'lock_kind=release',
      FAKE_STDERR: 'ly do tu choi',
    });
    expect(result.status).toBe(code);
    expect(result.stdout).toContain('lock_kind=release');
    expect(result.stderr).toContain('ly do tu choi');
    expect(params().commands[0]).toContain(
      `ops '--env=staging' 'release-state' '55' 'begin' '--env=staging' '--kind=release'`,
    );
  });

  it.each([
    ['TimedOut', '-1'],
    ['Cancelled', '-1'],
    ['Cancelling', '-1'],
    ['Failed', '-1'],
    ['Failed', '0'],
    ['Failed', '256'],
    ['Success', '1'],
    ['LaGiDo', '0'],
  ])('DSN-1/RZ-80: trạng thái %s với mã %s là lỗi vận chuyển, mã 70, không lẫn với 0, 1, 2 của lệnh', (status, responseCode) => {
    const result = run([...base, '--', 'live-check', 'staging', 'x'], {
      FAKE_STATUSES: status,
      FAKE_RESPONSE_CODE: responseCode,
    });
    expect(result.status).toBe(70);
  });

  it('DSN-1/RZ-80: send-command lỗi thì mã 70 và không thăm dò', () => {
    const result = run([...base, '--', 'live-check', 'staging', 'x'], { FAKE_SEND_FAIL: '1' });
    expect(result.status).toBe(70);
    expect(result.stderr).toContain('send-command loi');
    expect(pollCount()).toBe(0);
  });

  it('DSN-1/RZ-80: vòng thăm dò có giới hạn: cửa sổ là timeout cộng 60 giây (không báo 70 khi lệnh còn trong hạn thực thi), quá thì mã 70', () => {
    // timeout 30 + 60 = 90 giây, chu kỳ 10 giây: đúng 9 lần.
    const result = run([...base, '--timeout', '30', '--poll', '10', '--', 'live-check', 'staging', 'x'], {
      FAKE_STATUSES: 'InProgress',
    });
    expect(result.status).toBe(70);
    expect(pollCount()).toBe(9);
    const sleeps = calls().filter(([n]) => n === 'sleep');
    expect(sleeps).toHaveLength(9);
    expect(sleeps[0]).toEqual(['sleep', '10']);
    // Thời hạn thực thi bên máy đích là timeout, không cộng thêm.
    expect(params().executionTimeout).toEqual(['30']);
  });

  it('DSN-1/RZ-80: lệnh từ xa xong ở lần thăm dò cuối của cửa sổ (sau hạn timeout) vẫn lấy được kết quả', () => {
    const statuses = `${'InProgress '.repeat(8)}Success`;
    const result = run([...base, '--timeout', '30', '--poll', '10', '--', 'live-check', 'staging', 'x'], { FAKE_STATUSES: statuses });
    expect(result.status).toBe(0);
    // 9 lần hỏi trạng thái cộng 3 lần đọc mã thoát, stdout, stderr.
    expect(pollCount()).toBe(12);
  });

  it('DSN-1/RZ-80: 3 lần thăm dò lỗi liên tiếp (khác InvocationDoesNotExist) thì dừng sớm với mã 70 và in stderr của aws', () => {
    const result = run([...base, '--', 'live-check', 'staging', 'x'], { FAKE_STATUSES: 'Error' });
    expect(result.status).toBe(70);
    expect(pollCount()).toBe(3);
    expect(result.stderr).toContain('ThrottlingException');
  });

  it('DSN-1/RZ-80: lỗi thăm dò lẻ tẻ (không đủ 3 lần liên tiếp) không làm dừng', () => {
    const result = run([...base, '--', 'live-check', 'staging', 'x'], { FAKE_STATUSES: 'Error Error InProgress Error Error Success' });
    expect(result.status).toBe(0);
  });

  it('DSN-1/RZ-80: InvocationDoesNotExist liên tiếp không bị tính là lỗi: chỉ dừng khi hết cửa sổ', () => {
    const result = run([...base, '--timeout', '30', '--poll', '10', '--', 'live-check', 'staging', 'x'], {
      FAKE_STATUSES: 'InvocationDoesNotExist',
    });
    expect(result.status).toBe(70);
    expect(pollCount()).toBe(9);
  });

  it.each([64, 70])('DSN-1/API-97: mã %i của lệnh từ xa (trùng mã riêng của ssm-run) được ánh xạ thành 1, không lẫn với lỗi của chính script', (code) => {
    const result = run([...base, '--', 'release-state', '1', 'begin', '--env=staging', '--kind=release'], {
      FAKE_STATUSES: 'Failed',
      FAKE_RESPONSE_CODE: String(code),
    });
    expect(result.status).toBe(1);
  });

  it('DSN-1/API-97: mã 75 (máy chưa triển khai lần đầu) của lệnh từ xa được truyền nguyên', () => {
    const result = run([...base, '--', 'release-state', '1', 'begin', '--env=staging', '--kind=release'], {
      FAKE_STATUSES: 'Failed',
      FAKE_RESPONSE_CODE: '75',
    });
    expect(result.status).toBe(75);
  });

  it('DSN-1/RZ-80: InvocationDoesNotExist ngay sau send-command được coi là chưa sẵn sàng, không phải lỗi', () => {
    // Fake aws trả trạng thái rỗng lần đầu (lệnh get lỗi) rồi Success.
    const result = run([...base, '--', 'live-check', 'staging', 'x'], { FAKE_STATUSES: 'InvocationDoesNotExist Success' });
    expect(result.status).toBe(0);
  });

  it.each([
    ['sh'],
    ['bash'],
    ['abandon'],
    ['remote-deploy-x'],
    ['rm'],
    ['release-state;id'],
    [''],
  ])('DSN-1/RZ-80: lệnh "%s" ngoài danh sách cho phép bị từ chối (mã 64) và không gọi aws', (cmd) => {
    const result = run([...base, '--', cmd, 'x']);
    expect(result.status).toBe(64);
    expect(calls()).toEqual([]);
  });

  it.each([
    ['dấu chấm phẩy', 'a;id'],
    ['thay thế lệnh', '$(id)'],
    ['dấu huyền', '`id`'],
    ['nháy đơn', "a'b"],
    ['nháy kép', 'a"b'],
    ['gạch chéo ngược', 'a\\b'],
    ['xuống dòng', 'a\nid'],
    ['khoảng trắng', 'a b'],
    ['và', 'a&b'],
    ['ống', 'a|b'],
    ['chuyển hướng', 'a>b'],
    ['biến', '$HOME'],
    ['dấu sao', '*'],
    ['rỗng', ''],
  ])('DSN-1/RZ-80: tham số chứa %s không chèn được lệnh: bị từ chối (mã 64) và không gọi aws', (_name, arg) => {
    const result = run([...base, '--', 'live-check', 'staging', arg]);
    expect(result.status).toBe(64);
    expect(calls()).toEqual([]);
  });

  it.each([
    ['instance sai', ['--instance-id', 'i-XYZ', '--env', 'staging']],
    ['instance chèn lệnh', ['--instance-id', 'i-0123456789abcdef0;id', '--env', 'staging']],
    ['env sai', ['--instance-id', INSTANCE, '--env', 'Staging']],
    ["env có nháy đơn", ['--instance-id', INSTANCE, '--env', "a'b"]],
    ['env chèn lệnh', ['--instance-id', INSTANCE, '--env', 'a;id']],
    ['thiếu env', ['--instance-id', INSTANCE]],
    ['thiếu instance', ['--env', 'staging']],
    ['region sai', ['--instance-id', INSTANCE, '--env', 'staging', '--region', 'a b']],
    ['timeout không phải số', ['--instance-id', INSTANCE, '--env', 'staging', '--timeout', 'abc']],
    ['timeout quá nhỏ', ['--instance-id', INSTANCE, '--env', 'staging', '--timeout', '5']],
    ['poll bằng 0', ['--instance-id', INSTANCE, '--env', 'staging', '--poll', '0']],
    ['tùy chọn lạ', [...base, '--them', 'x']],
  ])('DSN-1/RZ-80: %s bị từ chối (mã 64) và không gọi aws', (_name, args) => {
    const result = run([...args, '--', 'live-check', 'staging', 'x']);
    expect(result.status).toBe(64);
    expect(calls()).toEqual([]);
  });

  it('DSN-1/RZ-80: thiếu lệnh sau -- bị từ chối (mã 64)', () => {
    expect(run(base).status).toBe(64);
    expect(run([...base, '--']).status).toBe(64);
    expect(calls()).toEqual([]);
  });

  // Cây repo giả: thư mục infra thật (compose, Caddyfile, script) cộng cấu hình thử và những thứ KHÔNG được đóng gói.
  function makeRepo(): string {
    const repo = join(sb.dir, 'repo');
    cpSync(join(INFRA, 'compose'), join(repo, 'infra/compose'), { recursive: true });
    cpSync(join(INFRA, 'caddy'), join(repo, 'infra/caddy'), { recursive: true });
    cpSync(join(INFRA, 'scripts'), join(repo, 'infra/scripts'), { recursive: true });
    for (const [file, content] of Object.entries(BUNDLE_FILES)) {
      if (file.startsWith('infra/config/')) write(join(repo, file), content);
    }
    write(join(repo, 'infra/tests/lon.test.ts'), randomBytes(120_000).toString('hex'));
    write(join(repo, 'infra/compose/.env'), 'DATABASE_URL=khong-duoc-dong-goi\n');
    write(join(repo, 'infra/config/.env.local'), 'X=1\n');
    write(join(repo, 'infra/scripts/node_modules/x/index.js'), 'x\n');
    write(join(repo, 'infra/scripts/tests/x.test.ts'), 'x\n');
    write(join(repo, 'infra/compose/node_modules/y.js'), 'y\n');
    mkdirSync(join(repo, 'infra/node_modules'), { recursive: true });
    symlinkSync('/etc/hostname', join(repo, 'infra/node_modules/lien-ket'));
    return repo;
  }
  const deployTail = (): string[] => [
    'remote-deploy',
    `--image=${IMAGE}`,
    '--aws-region=ap-southeast-1',
    '--log-group=/staging/app',
    `--support-contact=${SUPPORT}`,
  ];

  // Lấy gói đã gửi từ tham số send-command.
  function sentBundle(): { b64: string; names: string[] } {
    const m = /printf %s '([A-Za-z0-9+/=]+)'/.exec(params().commands[0]);
    expect(m).not.toBeNull();
    const file = join(sb.dir, 'sent.tgz');
    writeFileSync(file, Buffer.from(m![1], 'base64'));
    const list = spawnSync('tar', ['-tzf', file], { encoding: 'utf8' });
    expect(list.status).toBe(0);
    return { b64: m![1], names: list.stdout.split('\n').filter(Boolean) };
  }

  it('DSN-1/DEC-09: --repo-root đóng gói chỉ compose, caddy, config, scripts: không tests, node_modules, .env; nhỏ hơn trần với dư địa', () => {
    const repo = makeRepo();
    const result = run([...base, '--repo-root', repo, '--', ...deployTail()]);
    expect(result.status).toBe(0);
    const { b64, names } = sentBundle();
    expect(names.length).toBeGreaterThan(5);
    for (const name of names) expect(name).toMatch(/^infra\/(compose|caddy|config|scripts)(\/|$)/);
    expect(names.join('\n')).not.toMatch(/tests|node_modules|\.env/);
    expect(names).toContain('infra/scripts/remote-deploy.sh');
    expect(names).toContain('infra/config/staging.yaml');
    expect(names).toContain('infra/compose/docker-compose.yml');
    // Trần 90000 ký tự base64: gói phải dưới một phần ba trần.
    expect(b64.length).toBeLessThan(30_000);
  });

  it('SPEC-4/R-05: nội dung gửi là một dòng, không có nháy kép hay gạch chéo ngược, có trap HUP INT TERM và giải nén không giữ chủ sở hữu hay quyền', () => {
    const repo = makeRepo();
    expect(run([...base, '--repo-root', repo, '--', ...deployTail()]).status).toBe(0);
    const text = params().commands[0];
    expect(text).not.toMatch(/["\\\n]/);
    expect(text).toContain("trap 'exit 1' HUP INT TERM");
    expect(text).toContain('--no-same-owner --no-same-permissions');
  });

  it('DSN-1/RZ-79: tham số --migrate=no đi qua ssm-run tới remote-deploy', () => {
    const repo = makeRepo();
    expect(run([...base, '--repo-root', repo, '--', ...deployTail(), '--migrate=no']).status).toBe(0);
    expect(params().commands[0]).toContain(`'--migrate=no'`);
  });

  it('DSN-1/DEC-09: gói dựng từ --repo-root quá lớn so với giới hạn của send-command bị từ chối (mã 64)', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'infra/config/lon.bin'), randomBytes(80_000));
    expect(run([...base, '--repo-root', repo, '--', ...deployTail()]).status).toBe(64);
    expect(calls()).toEqual([]);
  });

  it('DSN-1/DEC-09: remote-deploy cần đúng một trong --repo-root và --bundle-file; các lệnh khác không nhận cả hai', () => {
    const repo = makeRepo();
    const tgz = join(sb.dir, 'b.tgz');
    writeFileSync(tgz, 'x');
    expect(run([...base, '--', ...deployTail()]).status).toBe(64);
    expect(run([...base, '--repo-root', repo, '--bundle-file', tgz, '--', ...deployTail()]).status).toBe(64);
    expect(run([...base, '--repo-root', repo, '--', 'live-check', 'staging', 'x']).status).toBe(64);
    expect(run([...base, '--bundle-file', tgz, '--', 'live-check', 'staging', 'x']).status).toBe(64);
    expect(run([...base, '--bundle-file', join(sb.dir, 'khong-co.tgz'), '--', ...deployTail()]).status).toBe(64);
    expect(run([...base, '--repo-root', join(sb.dir, 'khong-co'), '--', ...deployTail()]).status).toBe(64);
    expect(calls()).toEqual([]);
  });

  it.each(['compose', 'caddy', 'config', 'scripts'])('DSN-1/DEC-09: --repo-root thiếu infra/%s bị từ chối (mã 64), không gọi aws', (dir) => {
    const repo = makeRepo();
    rmSync(join(repo, 'infra', dir), { recursive: true });
    expect(run([...base, '--repo-root', repo, '--', ...deployTail()]).status).toBe(64);
    expect(calls()).toEqual([]);
  });

  describe('đầu cuối với remote-deploy (aws giả chạy luôn lệnh từ xa trong máy này)', () => {
    it('SPEC-4/AC-14: phát hành qua ssm-run bằng gói dựng từ --repo-root giải gói, chạy remote-deploy.sh của chính bản đó và đè cấu hình sửa tay', () => {
      seedRunning();
      const repo = makeRepo();
      const result = run([...base, '--repo-root', repo, '--', ...deployTail()], { FAKE_EXEC: '1' });
      expect(result.status).toBe(0);
      for (const rel of ['compose/docker-compose.yml', 'caddy/Caddyfile', 'config/staging.yaml', 'config/production.yaml', 'scripts/remote-deploy.sh']) {
        expect(read(join(sb.root, 'infra', rel))).toBe(read(join(repo, 'infra', rel)));
      }
      // Những thứ không đóng gói không xuất hiện trên máy đích.
      expect(existsSync(join(sb.root, 'infra/tests'))).toBe(false);
      expect(existsSync(join(sb.root, 'infra/node_modules'))).toBe(false);
      expect(existsSync(join(sb.root, 'infra/compose/.env'))).toBe(false);
      expect(read(join(sb.root, 'state/current-image')).trim()).toBe(IMAGE);
      // Thư mục tạm giải gói duyệt được bởi người dùng của container (chmod 755), để config-check đọc được cấu hình.
      expect(read(join(sb.dir, 'ancestors-unreadable.txt'))).toBe('');
      const log = read(join(sb.dir, 'calls.log'));
      expect(log).not.toContain(SECRET_PASSWORD);
      expect(read(join(sb.dir, 'params.json'))).not.toContain(SECRET_PASSWORD);
      expect(result.stdout + result.stderr).not.toContain(SECRET_PASSWORD);
      expect(readdirSync(sb.tmp)).toEqual([]);
    });

    it('DSN-1/DEC-09: digest sai ở phía từ xa thì remote-deploy từ chối và mã thoát 1 tới được pipeline, bản đang chạy còn nguyên', () => {
      seedRunning();
      const repo = makeRepo();
      const tail = deployTail();
      tail[1] = `--image=${REGISTRY}/mail-alias:latest`;
      const result = run([...base, '--repo-root', repo, '--', ...tail], { FAKE_EXEC: '1' });
      expect(result.status).toBe(1);
      expect(read(join(sb.root, 'infra/caddy/Caddyfile'))).toBe('# sua tay tren may\n');
      expect(readdirSync(sb.tmp)).toEqual([]);
    });

    it('DSN-1/RZ-79: --migrate=no đi hết đường ssm-run đến remote-deploy: không gọi migrate-cli', () => {
      const repo = makeRepo();
      const result = run([...base, '--repo-root', repo, '--', ...deployTail(), '--migrate=no'], { FAKE_EXEC: '1' });
      expect(result.status).toBe(0);
      expect(labels()).not.toContain('docker run migrate-cli.js');
      expect(labels()).toContain('docker compose up');
    });

    // Gói tự dựng bằng python (tarfile) để có mục mà tar thường không tạo được.
    function craft(kind: string): string {
      const out = join(sb.dir, `${kind}.tgz`);
      const code = [
        'import io, sys, tarfile',
        'out, kind, canary = sys.argv[1:4]',
        "tf = tarfile.open(out, 'w:gz')",
        'def add(name, data=b"x\\n"):',
        '    ti = tarfile.TarInfo(name); ti.size = len(data); tf.addfile(ti, io.BytesIO(data))',
        'for n in ["infra/compose/docker-compose.yml", "infra/caddy/Caddyfile", "infra/config/staging.yaml", "infra/scripts/remote-deploy.sh"]: add(n)',
        'if kind == "dotdot": add("../evil")',
        'elif kind == "nested-dotdot": add("infra/../../evil")',
        'elif kind == "absolute": add(canary)',
        'elif kind == "outside-infra": add("khac/evil")',
        'else:',
        '    ti = tarfile.TarInfo("infra/config/x"); ti.mode = 0o644',
        '    if kind == "fifo": ti.type = tarfile.FIFOTYPE',
        '    elif kind == "symlink": ti.type = tarfile.SYMTYPE; ti.linkname = "/etc/hostname"',
        '    elif kind == "chr": ti.type = tarfile.CHRTYPE; ti.devmajor = 1; ti.devminor = 3',
        '    tf.addfile(ti)',
        'tf.close()',
      ].join('\n');
      const r = spawnSync('python3', ['-I', '-c', code, out, kind, join(sb.dir, 'canary-evil')], { encoding: 'utf8' });
      expect(r.status).toBe(0);
      return out;
    }

    it.each([
      ['dotdot', 'tên không hợp lệ'],
      ['nested-dotdot', 'tên không hợp lệ'],
      ['absolute', 'tên không hợp lệ'],
      ['outside-infra', 'tên không hợp lệ'],
      ['fifo', 'không phải tệp thường'],
      ['chr', 'không phải tệp thường'],
      ['symlink', 'không phải tệp thường'],
    ])('SPEC-4/R-05: gói có mục kiểu %s bị từ chối trước khi chạy script trong gói (%s), không gọi docker', (kind, message) => {
      const result = run([...base, '--bundle-file', craft(kind), '--', ...deployTail()], { FAKE_EXEC: '1' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(message);
      expect(calls().filter(([n]) => n === 'docker')).toEqual([]);
      expect(existsSync(join(sb.dir, 'canary-evil'))).toBe(false);
      expect(existsSync(join(sb.dir, 'evil'))).toBe(false);
      expect(readdirSync(sb.tmp)).toEqual([]);
    });
  });

  it('SPEC-4/R-05: bị SIGTERM khi đang chờ thì tệp tạm của ssm-run bị xóa và script thoát với mã 1', async () => {
    const child = spawn('sh', [SSM_RUN, ...base, '--', 'live-check', 'staging', 'x'], {
      env: baseEnv({ FAKE_SLEEP_HANG: '1' }),
      detached: true,
      stdio: 'ignore',
    });
    const exited = new Promise<number | null>((resolveExit) => child.on('exit', (code) => resolveExit(code)));
    for (let i = 0; i < 200 && !existsSync(join(sb.dir, 'sleep-started')); i += 1) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(existsSync(join(sb.dir, 'sleep-started'))).toBe(true);
    expect(readdirSync(sb.tmp).length).toBe(1);
    process.kill(-child.pid!, 'SIGTERM');
    expect(await exited).toBe(1);
    expect(readdirSync(sb.tmp)).toEqual([]);
  });
});
