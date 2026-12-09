import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const INFRA = resolve(__dirname, '..');
const REPO = resolve(INFRA, '..');
const COMPOSE_FILE = join(INFRA, 'compose/docker-compose.yml');
const DOCKERFILE = join(INFRA, 'docker/Dockerfile');
const ENTRYPOINT = join(INFRA, 'docker/web-static-entrypoint.sh');
const DOCKERIGNORE = join(REPO, '.dockerignore');
const DOCKER_TIMEOUT_MS = 60_000;

// Giá trị giả hoàn toàn. Địa chỉ email ghép lúc chạy (lint cấm literal địa chỉ email, SPEC-4/AC-95).
const FAKE_DB_URL = ['postgres', '://app:fake-password@db.invalid:5432/app'].join('');
// Múi giờ web mặc định theo quyết định của owner (GMT+7), khớp DEFAULT_COMPANY_TIMEZONE của apps/web/src/mail/company-config.ts.
const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const SUPPORT_EMAIL = ['support', 'example.invalid'].join('@');
const IMAGE = 'registry.invalid/mail-alias@sha256:' + 'a'.repeat(64);
const ENV = {
  APP_IMAGE: IMAGE,
  DATABASE_URL: FAKE_DB_URL,
  CONFIG_HOST_PATH: '/opt/mail-alias/config/staging.yaml',
  AWSLOGS_REGION: 'region-gia-1',
  AWSLOGS_GROUP: '/mail-alias/gia',
  SITE_ADDRESS: 'app.example.invalid',
  MAX_BODY_BYTES: '1048576',
  API_URL: 'https://app.example.invalid',
  SUPPORT_CONTACT_EMAIL: SUPPORT_EMAIL,
};

interface Service {
  image: string;
  command: string[] | null;
  entrypoint: string[] | null;
  init?: boolean;
  restart?: string;
  stop_grace_period?: string;
  environment?: Record<string, string>;
  ports?: Array<{ target: number; published: string; protocol: string }>;
  volumes?: Array<{ type: string; source: string; target: string; read_only?: boolean }>;
  logging?: { driver: string; options: Record<string, string> };
  depends_on?: Record<string, { condition: string }>;
  user?: string;
  cap_drop?: string[];
  cap_add?: string[];
  security_opt?: string[];
}
interface Rendered {
  services: Record<string, Service>;
  volumes: Record<string, unknown>;
}

function compose(env: Record<string, string | undefined>) {
  return spawnSync('docker', ['compose', '-f', COMPOSE_FILE, 'config', '--format', 'json'], {
    encoding: 'utf8',
    timeout: DOCKER_TIMEOUT_MS,
    // PATH và HOME để docker tìm được cấu hình; mọi biến còn lại do test đặt.
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  });
}

function render(env: Record<string, string | undefined> = ENV): Rendered {
  const result = compose(env);
  if (result.status !== 0) throw new Error(`docker compose config lỗi: ${result.stderr}`);
  return JSON.parse(result.stdout) as Rendered;
}

// "50s", "1m0s", "1m" (Compose in thời lượng theo Go) thành giây.
function seconds(duration: string): number {
  let total = 0;
  for (const [, amount, unit] of duration.matchAll(/(\d+)([hms])/g)) {
    total += Number(amount) * { h: 3600, m: 60, s: 1 }[unit as 'h' | 'm' | 's'];
  }
  return total;
}

describe('docker-compose.yml', () => {
  let rendered: Rendered;
  beforeAll(() => {
    rendered = render();
  }, DOCKER_TIMEOUT_MS);

  const service = (name: string): Service => {
    const found = rendered.services[name];
    if (!found) throw new Error(`thiếu service ${name}`);
    return found;
  };

  it('DSN-1/CMP-16: có đúng bốn service api, worker, web-static và caddy', () => {
    expect(Object.keys(rendered.services).sort()).toEqual(['api', 'caddy', 'web-static', 'worker']);
  });

  it('DM-36: api, worker và web-static dùng cùng một image lấy từ một biến (một artifact, một digest)', () => {
    expect(service('api').image).toBe(IMAGE);
    expect(service('worker').image).toBe(IMAGE);
    expect(service('web-static').image).toBe(IMAGE);
  });

  it('DM-36: thiếu APP_IMAGE thì Compose từ chối thay vì dùng image mặc định', () => {
    const result = compose({ ...ENV, APP_IMAGE: undefined });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('APP_IMAGE');
  }, DOCKER_TIMEOUT_MS);

  it('DM-36: RELEASE_VERSION chỉ nạp lúc build vào image, Compose không ghi đè nó ở service nào', () => {
    for (const name of ['api', 'worker', 'web-static', 'caddy']) {
      expect(Object.keys(service(name).environment ?? {}), name).not.toContain('RELEASE_VERSION');
    }
  });

  it('DSN-1/CMP-16: api chạy dist/main.js, worker chạy dist/worker.js, cả hai có init để nhận SIGTERM', () => {
    expect(service('api').command).toEqual(['node', 'dist/main.js']);
    expect(service('worker').command).toEqual(['node', 'dist/worker.js']);
    expect(service('api').init).toBe(true);
    expect(service('worker').init).toBe(true);
  });

  it('DSN-1/CMP-16: worker có stop_grace_period từ 45 đến 60 giây (tắt êm 30 giây cộng 10 giây đóng pool)', () => {
    const grace = seconds(service('worker').stop_grace_period ?? '');
    expect(grace).toBeGreaterThanOrEqual(45);
    expect(grace).toBeLessThanOrEqual(60);
  });

  it('DM-43: api, worker và caddy ghi log bằng awslogs với region và group lấy từ biến, theo stream của container', () => {
    for (const name of ['api', 'worker', 'caddy']) {
      const logging = service(name).logging;
      expect(logging?.driver, name).toBe('awslogs');
      expect(logging?.options['awslogs-region'], name).toBe(ENV.AWSLOGS_REGION);
      expect(logging?.options['awslogs-group'], name).toBe(ENV.AWSLOGS_GROUP);
      expect(logging?.options['tag'], name).toBe('{{.Name}}');
    }
  });

  it('DM-43: log group do hạ tầng tạo (kèm thời hạn giữ 90 ngày), không do Docker tự tạo', () => {
    for (const name of ['api', 'worker', 'caddy']) {
      expect(service(name).logging?.options['awslogs-create-group'], name).toBe('false');
    }
  });

  it('DM-43: thiếu AWSLOGS_REGION hoặc AWSLOGS_GROUP thì Compose từ chối', () => {
    for (const name of ['AWSLOGS_REGION', 'AWSLOGS_GROUP']) {
      const result = compose({ ...ENV, [name]: undefined });
      expect(result.status, name).not.toBe(0);
      expect(result.stderr, name).toContain(name);
    }
  }, DOCKER_TIMEOUT_MS);

  it('DSN-1/CMP-16: api và worker không publish cổng ra ngoài; chỉ caddy publish 80 và 443', () => {
    expect(service('api').ports ?? []).toEqual([]);
    expect(service('worker').ports ?? []).toEqual([]);
    expect(service('web-static').ports ?? []).toEqual([]);
    const published = (service('caddy').ports ?? []).map((p) => `${p.published}:${p.target}/${p.protocol}`);
    expect(published.sort()).toEqual(['443:443/tcp', '80:80/tcp']);
  });

  it('DSN-1/CMP-16: api có DATABASE_URL, CONFIG_FILE và PORT; worker có DATABASE_URL và CONFIG_FILE từ biến, tệp cấu hình gắn chỉ đọc', () => {
    for (const name of ['api', 'worker']) {
      const svc = service(name);
      expect(svc.environment?.DATABASE_URL, name).toBe(FAKE_DB_URL);
      expect(svc.environment?.CONFIG_FILE, name).toBe('/etc/mail-alias/config.yaml');
      const mount = svc.volumes?.find((v) => v.target === '/etc/mail-alias/config.yaml');
      expect(mount, name).toMatchObject({ type: 'bind', source: ENV.CONFIG_HOST_PATH, read_only: true });
    }
    expect(service('api').environment?.PORT).toBe('3000');
  });

  it('DSN-1/CMP-16: thiếu DATABASE_URL hoặc CONFIG_HOST_PATH thì Compose từ chối (không có mặc định)', () => {
    for (const name of ['DATABASE_URL', 'CONFIG_HOST_PATH']) {
      const result = compose({ ...ENV, [name]: undefined });
      expect(result.status, name).not.toBe(0);
      expect(result.stderr, name).toContain(name);
    }
  }, DOCKER_TIMEOUT_MS);

  it('DSN-1/CMP-16: tệp Compose không chứa bí mật hay chuỗi kết nối viết cứng', () => {
    const text = readFileSync(COMPOSE_FILE, 'utf8');
    expect(text).not.toMatch(/postgres(ql)?:\/\//i);
    expect(text).not.toMatch(/(password|secret|token|api[_-]?key)\s*[:=]\s*[^\s$]/i);
    expect(text).not.toMatch(/AKIA[0-9A-Z]{16}/);
    // Mọi giá trị riêng của môi trường là tham chiếu biến, không có giá trị cứng.
    expect(text).toMatch(/DATABASE_URL:\s*\$\{DATABASE_URL:\?/);
  });

  it('DSN-1/CMP-16: api và worker restart tự động, caddy cũng vậy; web-static chạy một lần rồi thoát', () => {
    for (const name of ['api', 'worker', 'caddy']) expect(service(name).restart, name).toBe('unless-stopped');
    expect(service('web-static').restart).toBe('no');
  });

  it('DSN-1/CMP-16: web-static chép web vào volume mà caddy gắn chỉ đọc ở đúng WEB_ROOT, caddy chờ web-static xong', () => {
    const writer = service('web-static').volumes?.find((v) => v.type === 'volume');
    const reader = service('caddy').volumes?.find((v) => v.type === 'volume' && v.source === writer?.source);
    expect(writer?.source).toBeTruthy();
    expect(reader).toBeTruthy();
    expect(reader?.read_only).toBe(true);
    expect(writer?.read_only).not.toBe(true);
    expect(service('caddy').environment?.WEB_ROOT).toBe(reader?.target);
    expect(service('web-static').environment?.WEB_TARGET_DIR).toBe(writer?.target);
    expect(service('caddy').depends_on?.['web-static']?.condition).toBe('service_completed_successfully');
    expect(Object.keys(rendered.volumes)).toContain(writer?.source);
  });

  it('DM-43: web-static sinh config.json từ API_URL và SUPPORT_CONTACT_EMAIL, nguồn web là thư mục trong image', () => {
    const web = service('web-static');
    expect(web.entrypoint).toEqual(['/usr/local/bin/web-static-entrypoint.sh']);
    expect(web.environment?.API_URL).toBe(ENV.API_URL);
    expect(web.environment?.SUPPORT_CONTACT_EMAIL).toBe(SUPPORT_EMAIL);
    expect(web.environment?.WEB_SOURCE_DIR).toBe('/opt/web');
    for (const name of ['API_URL', 'SUPPORT_CONTACT_EMAIL']) {
      const result = compose({ ...ENV, [name]: undefined });
      expect(result.status, name).not.toBe(0);
      expect(result.stderr, name).toContain(name);
    }
  }, DOCKER_TIMEOUT_MS);

  it('DSN-1/CMP-16: caddy nhận đủ bốn biến của Caddyfile và gắn đúng Caddyfile của repo chỉ đọc', () => {
    const caddy = service('caddy');
    expect(caddy.environment).toMatchObject({
      SITE_ADDRESS: ENV.SITE_ADDRESS,
      MAX_BODY_BYTES: ENV.MAX_BODY_BYTES,
      API_UPSTREAM: 'api:3000',
    });
    expect(caddy.environment?.WEB_ROOT).toBeTruthy();
    const mount = caddy.volumes?.find((v) => v.target === '/etc/caddy/Caddyfile');
    expect(mount).toMatchObject({ type: 'bind', source: join(INFRA, 'caddy/Caddyfile'), read_only: true });
    for (const name of ['SITE_ADDRESS', 'MAX_BODY_BYTES']) {
      const result = compose({ ...ENV, [name]: undefined });
      expect(result.status, name).not.toBe(0);
      expect(result.stderr, name).toContain(name);
    }
  }, DOCKER_TIMEOUT_MS);

  it('DSN-1/CMP-16: caddy tin chứng chỉ và dữ liệu vào volume bền, không mất khi tạo lại container', () => {
    const data = service('caddy').volumes?.find((v) => v.target === '/data');
    expect(data?.type).toBe('volume');
    expect(Object.keys(rendered.volumes)).toContain(data?.source);
  });

  it('DSN-1/CMP-16: api, worker và web-static bỏ mọi capability và cấm nâng quyền', () => {
    for (const name of ['api', 'worker', 'web-static', 'caddy']) {
      expect(service(name).cap_drop, name).toEqual(['ALL']);
      expect(service(name).security_opt, name).toEqual(['no-new-privileges:true']);
    }
  });

  it('DSN-1/CMP-16: caddy chỉ thêm lại NET_BIND_SERVICE (bind 80 và 443), api và worker không thêm capability nào', () => {
    expect(service('caddy').cap_add).toEqual(['NET_BIND_SERVICE']);
    for (const name of ['api', 'worker', 'web-static']) expect(service(name).cap_add ?? [], name).toEqual([]);
  });

  it('DM-36: image caddy ghim phiên bản chính xác kèm digest, không latest', () => {
    expect(service('caddy').image).toMatch(/^caddy:\d+\.\d+\.\d+-alpine@sha256:[0-9a-f]{64}$/);
  });

  it('DSN-1/CMP-16: api là upstream của caddy ở cổng PORT và caddy chạy sau api', () => {
    expect(service('caddy').environment?.API_UPSTREAM).toBe(`api:${service('api').environment?.PORT}`);
    expect(service('caddy').depends_on?.api).toBeTruthy();
  });
});

describe('Dockerfile', () => {
  const text = readFileSync(DOCKERFILE, 'utf8');
  const lines = text.split('\n').map((line) => line.trim());
  const froms = lines.filter((line) => /^FROM\s/i.test(line));
  const lastFrom = lines.map((line, index) => (/^FROM\s/i.test(line) ? index : -1)).filter((i) => i >= 0).pop() ?? 0;
  const finalStage = lines.slice(lastFrom);

  it('DM-36: nhiều giai đoạn, mọi FROM ghim phiên bản chính xác kèm digest, không latest', () => {
    expect(froms.length).toBeGreaterThanOrEqual(3);
    for (const from of froms) {
      expect(from, from).not.toMatch(/:latest\b/i);
      const base = from.replace(/^FROM\s+/i, '').split(/\s+/)[0];
      // Giai đoạn dùng lại giai đoạn trước (FROM build AS ...) thì không có tag.
      if (froms.some((other) => new RegExp(`\\sAS\\s+${base}$`, 'i').test(other))) continue;
      expect(base, from).toMatch(/^node:\d+\.\d+\.\d+-alpine[\d.]*@sha256:[0-9a-f]{64}$/);
    }
  });

  it('DM-36: nhận ARG RELEASE_VERSION ở giai đoạn cuối, kiểm là git SHA rồi nạp vào ENV RELEASE_VERSION', () => {
    const arg = finalStage.findIndex((line) => /^ARG\s+RELEASE_VERSION$/.test(line));
    const check = finalStage.findIndex((line) => /RELEASE_VERSION/.test(line) && /\[0-9a-f\]\{40\}/.test(line));
    const env = finalStage.findIndex((line) => /^ENV\s+RELEASE_VERSION=("?)\$\{?RELEASE_VERSION\}?\1$/.test(line));
    expect(arg).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(arg);
    expect(env).toBeGreaterThan(check);
    // Không có giá trị mặc định: thiếu thì build phải hỏng.
    expect(text).not.toMatch(/ARG\s+RELEASE_VERSION=/);
  });

  it('DSN-1/CMP-16: cài bằng pnpm install --frozen-lockfile, ghim phiên bản pnpm theo packageManager', () => {
    expect(text).toMatch(/pnpm install[^\n]*--frozen-lockfile/);
    const pinned = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { packageManager: string }).packageManager;
    expect(text).toContain(pinned);
  });

  it('DSN-1/CMP-16: giai đoạn cuối chạy không root (USER khác root và khác 0), trước CMD', () => {
    const user = finalStage.findIndex((line) => /^USER\s+(?!root\b|0\b)\S+/i.test(line));
    expect(user).toBeGreaterThanOrEqual(0);
    expect(finalStage.some((line) => /^USER\s+(root|0)\b/i.test(line))).toBe(false);
    const cmd = finalStage.findIndex((line) => /^CMD\s/.test(line));
    expect(cmd).toBeGreaterThan(user);
  });

  it('DSN-1/CMP-16: image chứa api, worker và ops-cli (dist của apps/api), web tĩnh và script của web-static', () => {
    expect(finalStage.some((line) => /^COPY\s+--from=\S+\s+\S*apps\/api\/dist\s+\S*dist\/?$/.test(line))).toBe(true);
    expect(finalStage.some((line) => /^COPY\s+--from=\S+\s+\S*apps\/web\/dist\s+\/opt\/web\/?$/.test(line))).toBe(true);
    expect(finalStage.some((line) => /^COPY\s+(--\S+\s+)*infra\/docker\/web-static-entrypoint\.sh\s+\/usr\/local\/bin\/web-static-entrypoint\.sh$/.test(line))).toBe(true);
    expect(finalStage.some((line) => /^CMD\s+\["node",\s*"dist\/main\.js"\]/.test(line))).toBe(true);
  });

  it('DSN-1/CMP-16: migration .sql vào image qua asset của nest build (nest-cli.json được chép vào giai đoạn build)', () => {
    const assets = JSON.parse(readFileSync(join(REPO, 'apps/api/nest-cli.json'), 'utf8')) as {
      compilerOptions: { assets: Array<{ include: string }> };
    };
    expect(assets.compilerOptions.assets.map((a) => a.include)).toContain('db/migrations/*.sql');
    expect(text).toMatch(/^COPY\s+(--\S+\s+)*apps\/api\/nest-cli\.json\s/m);
    expect(text).toMatch(/nest build|pnpm[^\n]*build/);
  });

  it('DSN-1/CMP-16: node_modules của image chỉ có dependencies chạy (pnpm deploy --prod) và dist không chứa file test', () => {
    expect(text).toMatch(/pnpm [^\n]*--filter @mail-alias\/api deploy --prod /);
    expect(text).toMatch(/find apps\/api\/dist -name '\*\.test\.\*' -delete/);
  });

  it('DSN-1/CMP-16: thư mục volume web thuộc người dùng không root để web-static ghi được vào volume mới', () => {
    expect(finalStage.some((line) => /mkdir[^\n]*\/srv\/web/.test(line) && /chown/.test(line))).toBe(true);
  });

  it('DSN-1/CMP-16: không chép cả cây nguồn, .env, specs hay .git vào image và không có ARG mang bí mật', () => {
    expect(text).not.toMatch(/^COPY\s+(--\S+\s+)*\.\s+\S+/m);
    expect(text).not.toMatch(/^(COPY|ADD)\b[^\n]*(\.env|specs|\.git\b)/m);
    expect(text).not.toMatch(/^ARG\s+\w*(PASSWORD|SECRET|TOKEN|KEY|CREDENTIAL)\w*/im);
  });
});

describe('.dockerignore', () => {
  it('DSN-1/CMP-16: ngữ cảnh build loại .env, .git, specs và node_modules của máy dev', () => {
    const entries = readFileSync(DOCKERIGNORE, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    for (const needed of ['.env', '.env.*', '.git', '.github', '.claude', '.skyline', 'specs', '**/node_modules', '**/dist']) {
      expect(entries, needed).toContain(needed);
    }
  });
});

describe('web-static-entrypoint.sh', () => {
  const root = mkdtempSync(join(tmpdir(), 'web-static-'));
  const source = join(root, 'source');
  const target = join(root, 'target');
  const GOOD = {
    API_URL: 'https://app.example.invalid',
    SUPPORT_CONTACT_EMAIL: SUPPORT_EMAIL,
  };

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  beforeEach(() => {
    rmSync(source, { recursive: true, force: true });
    rmSync(target, { recursive: true, force: true });
    mkdirSync(join(source, 'assets'), { recursive: true });
    writeFileSync(join(source, 'index.html'), '<!doctype html><title>web</title>');
    writeFileSync(join(source, 'assets/app-1.js'), 'console.log(1)');
    mkdirSync(target);
  });

  function run(env: Record<string, string | undefined> = {}, overrides: { source?: string; target?: string } = {}) {
    return spawnSync('sh', [ENTRYPOINT], {
      encoding: 'utf8',
      timeout: 30_000,
      cwd: root,
      env: {
        PATH: process.env.PATH,
        WEB_SOURCE_DIR: overrides.source ?? source,
        WEB_TARGET_DIR: overrides.target ?? target,
        ...GOOD,
        ...env,
      },
    });
  }

  function listing(dir: string): string[] {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1) + (entry.isDirectory() ? '/' : ''))
      .sort();
  }

  function config(): Record<string, unknown> {
    return JSON.parse(readFileSync(join(target, 'config.json'), 'utf8')) as Record<string, unknown>;
  }

  it('DM-43: chép toàn bộ web build vào volume và sinh config.json với địa chỉ API và địa chỉ liên hệ', () => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(join(target, 'index.html'), 'utf8')).toBe('<!doctype html><title>web</title>');
    expect(readFileSync(join(target, 'assets/app-1.js'), 'utf8')).toBe('console.log(1)');
    expect(config()).toEqual({ apiUrl: GOOD.API_URL, supportContactEmail: SUPPORT_EMAIL, companyTimezone: DEFAULT_TIMEZONE });
  });

  it('DM-43: chạy lại cho kết quả y hệt, không để tệp tạm, và bỏ tệp của bản web cũ', () => {
    writeFileSync(join(target, 'old-release.js'), 'cu');
    mkdirSync(join(target, 'old-dir'));
    writeFileSync(join(target, 'old-dir/x'), 'cu');
    expect(run().status).toBe(0);
    const first = listing(target);
    expect(first).toEqual(['assets/', 'assets/app-1.js', 'config.json', 'index.html']);
    expect(run().status).toBe(0);
    expect(listing(target)).toEqual(first);
    expect(config()).toEqual({ apiUrl: GOOD.API_URL, supportContactEmail: SUPPORT_EMAIL, companyTimezone: DEFAULT_TIMEZONE });
  });

  it('DM-43: config.json của bản build (nếu có) không thay được config.json sinh từ cấu hình', () => {
    writeFileSync(join(source, 'config.json'), '{"apiUrl":"https://khac.invalid"}');
    expect(run().status).toBe(0);
    expect(config().apiUrl).toBe(GOOD.API_URL);
  });

  it('DM-43: API_URL phải là origin trần http(s); URL có dấu / cuối, đường dẫn hoặc ký tự lạ thì thoát khác 0 và không đụng gì vào volume', () => {
    writeFileSync(join(target, 'keep.txt'), 'giu');
    const bad = [
      '',
      // Không được lỏng hơn schema web.origin (`new URL(v).origin === v`): live-check so chuỗi tuyệt đối.
      'https://App.example.invalid',
      'HTTPS://app.example.invalid',
      'Https://app.example.invalid',
      'https://a:443',
      'http://a:80',
      'http://a:08080',
      'https://a:0443',
      'https://a:65536',
      'https://a:99999',
      'https://a:',
      'https://a:00',
      'https://1.2.3',
      'http://0x7f.1',
      'https://a..b',
      'https://app.example.invalid/',
      'https://app.example.invalid/api',
      'https://app.example.invalid/api/',
      'https://app.example.invalid?x=1',
      'https://app.example.invalid#x',
      'https://app.example.invalid:',
      'https://app.example.invalid:80:80',
      'https://app.example.invalid:80a',
      'https://:443',
      'https://.example.invalid',
      'https://-example.invalid',
      'ftp://host.invalid',
      'javascript:alert(1)',
      'https://',
      'host.invalid',
      'https://host.invalid"',
      'https://host.invalid\\',
      'https://host .invalid',
      'https://$(touch pwned).invalid',
      'https://`touch pwned`.invalid',
      'https://host.invalid;touch pwned',
      'https://user@host.invalid',
      'https://host.invalid\n',
      'https://host.invalid\nb',
      'https://ok.invalid\n"x":"y"',
      'https://host.invalid{"a":1}',
      'https://host%22.invalid',
    ];
    for (const value of bad) {
      const result = run({ API_URL: value });
      expect(result.status, JSON.stringify(value)).not.toBe(0);
      expect(result.stderr, JSON.stringify(value)).toContain('API_URL');
      expect(existsSync(join(target, 'config.json')), JSON.stringify(value)).toBe(false);
      expect(readFileSync(join(target, 'keep.txt'), 'utf8')).toBe('giu');
      expect(existsSync(join(root, 'pwned'))).toBe(false);
    }
  });

  it('DM-43: API_URL hợp lệ đúng bằng web.origin của schema (new URL(v).origin === v) thì được ghi nguyên văn', () => {
    const good = [
      'https://app.example.invalid:8443',
      'http://localhost:3000',
      'http://localhost',
      'https://app.example.invalid',
      'http://a:8080',
      'http://1.2.3.4:3000',
      'https://a.b-c.example.invalid:65535',
    ];
    for (const value of good) {
      expect(new URL(value).origin, value).toBe(value);
      const result = run({ API_URL: value });
      expect(result.status, `${value}: ${result.stderr}`).toBe(0);
      expect(config().apiUrl, value).toBe(value);
    }
  });

  it('DM-43: SUPPORT_CONTACT_EMAIL phải là một địa chỉ gọn; giá trị sai thì thoát khác 0 và không đụng gì vào volume', () => {
    writeFileSync(join(target, 'keep.txt'), 'giu');
    const bad = [
      '',
      'khong-co-a-cong',
      ['a', 'b', 'example.invalid'].join('@'),
      ['', 'example.invalid'].join('@'),
      ['a', ''].join('@'),
      ['a', 'khong-co-cham'].join('@'),
      ['a b', 'example.invalid'].join('@'),
      ['a"b', 'example.invalid'].join('@'),
      ['a\\b', 'example.invalid'].join('@'),
      ['$(touch pwned)', 'example.invalid'].join('@'),
      ['a', 'example.invalid\n"x":"y"'].join('@'),
      ['a', 'example.invalid>'].join('@'),
      ['a%b', 'example.invalid'].join('@'),
      ['a', 'exam%ple.invalid'].join('@'),
      ['a', 'exam_ple.invalid'].join('@'),
      ['a', 'exam+ple.invalid'].join('@'),
      ['a', '.example.invalid'].join('@'),
      ['a', 'example.invalid.'].join('@'),
    ];
    for (const value of bad) {
      const result = run({ SUPPORT_CONTACT_EMAIL: value });
      expect(result.status, JSON.stringify(value)).not.toBe(0);
      expect(result.stderr, JSON.stringify(value)).toContain('SUPPORT_CONTACT_EMAIL');
      expect(existsSync(join(target, 'config.json')), JSON.stringify(value)).toBe(false);
      expect(readFileSync(join(target, 'keep.txt'), 'utf8')).toBe('giu');
      expect(existsSync(join(root, 'pwned'))).toBe(false);
    }
    const missing = run({ SUPPORT_CONTACT_EMAIL: undefined });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain('chưa đặt');
  });

  it('DM-43: giá trị hợp lệ có ký tự đặc biệt của shell không bị diễn giải và JSON vẫn hợp lệ', () => {
    const email = ['first.last+tag_1', 'sub-domain.example.invalid'].join('@');
    const url = 'http://api-1.internal:3000';
    expect(run({ SUPPORT_CONTACT_EMAIL: email, API_URL: url }).status).toBe(0);
    expect(config()).toEqual({ apiUrl: url, supportContactEmail: email, companyTimezone: DEFAULT_TIMEZONE });
  });

  it('DM-43: config.json luôn là JSON hợp lệ có đúng ba khóa apiUrl, supportContactEmail và companyTimezone, apiUrl là origin trần', () => {
    expect(run({ API_URL: 'http://localhost:8080' }).status).toBe(0);
    const parsed = config();
    expect(Object.keys(parsed).sort()).toEqual(['apiUrl', 'companyTimezone', 'supportContactEmail']);
    expect(parsed.apiUrl).toBe('http://localhost:8080');
    expect(new URL(String(parsed.apiUrl)).origin).toBe(parsed.apiUrl);
  });

  it('SPEC-3/AC-64, DSN-1/RZ-51: Compose truyền COMPANY_TIMEZONE cho web-static, và giá trị đó đi tới companyTimezone của config.json', () => {
    const web = render({ ...ENV, COMPANY_TIMEZONE: 'America/New_York' }).services['web-static'];
    expect(web?.environment?.COMPANY_TIMEZONE).toBe('America/New_York');
    expect(run({ COMPANY_TIMEZONE: web?.environment?.COMPANY_TIMEZONE }).status).toBe(0);
    expect(config().companyTimezone).toBe('America/New_York');
  }, DOCKER_TIMEOUT_MS);

  it('SPEC-3/AC-64, DSN-1/RZ-51: không đặt COMPANY_TIMEZONE thì Compose vẫn chạy (không bắt buộc), truyền giá trị rỗng và config.json giữ Asia/Ho_Chi_Minh', () => {
    const result = compose(ENV);
    expect(result.status, result.stderr).toBe(0);
    const web = (JSON.parse(result.stdout) as Rendered).services['web-static'];
    expect(web?.environment?.COMPANY_TIMEZONE).toBe('');
    expect(run({ COMPANY_TIMEZONE: web?.environment?.COMPANY_TIMEZONE }).status).toBe(0);
    expect(config().companyTimezone).toBe('Asia/Ho_Chi_Minh');
  }, DOCKER_TIMEOUT_MS);

  it('SPEC-3/AC-64: config.json có companyTimezone, mặc định Asia/Ho_Chi_Minh khi COMPANY_TIMEZONE không đặt hoặc rỗng', () => {
    expect(run().status).toBe(0);
    expect(config().companyTimezone).toBe('Asia/Ho_Chi_Minh');
    expect(run({ COMPANY_TIMEZONE: '' }).status).toBe(0);
    expect(config().companyTimezone).toBe('Asia/Ho_Chi_Minh');
  });

  it('SPEC-3/AC-64: COMPANY_TIMEZONE hợp lệ được ghi nguyên văn vào companyTimezone', () => {
    expect(run({ COMPANY_TIMEZONE: 'America/New_York' }).status).toBe(0);
    expect(config().companyTimezone).toBe('America/New_York');
  });

  it('SPEC-3/AC-64: COMPANY_TIMEZONE không phải múi giờ IANA hợp lệ thì thoát khác 0, nêu tên biến và không đụng gì vào volume', () => {
    for (const value of ['Khong/Co', 'GMT+7 ', '"x"', 'a\\b', '$(id)', 'Asia/Ho_Chi_Minh\n', '../..']) {
      const result = run({ COMPANY_TIMEZONE: value });
      expect(result.status, JSON.stringify(value)).not.toBe(0);
      expect(result.stderr, JSON.stringify(value)).toContain('COMPANY_TIMEZONE');
      expect(existsSync(join(target, 'config.json')), JSON.stringify(value)).toBe(false);
      expect(listing(target), JSON.stringify(value)).toEqual([]);
    }
  });

  it('DM-43: cp lỗi giữa chừng thì index.html, config.json và tệp cũ còn nguyên, không còn .config.json.*; chạy lại hai lần vẫn đúng', () => {
    if (process.getuid?.() === 0) return; // root đọc được mọi tệp nên không gây được lỗi chép
    const oldConfig = '{"apiUrl":"https://cu.invalid","supportContactEmail":"cu"}';
    writeFileSync(join(target, 'index.html'), 'dang-phuc-vu');
    writeFileSync(join(target, 'config.json'), oldConfig);
    mkdirSync(join(target, 'assets'));
    writeFileSync(join(target, 'assets/old-hash.js'), 'cu');
    mkdirSync(join(source, 'khoa'));
    writeFileSync(join(source, 'khoa/x'), 'x');
    chmodSync(join(source, 'khoa'), 0o000);
    try {
      expect(run().status).not.toBe(0);
      expect(readFileSync(join(target, 'index.html'), 'utf8')).toBe('dang-phuc-vu');
      expect(readFileSync(join(target, 'config.json'), 'utf8')).toBe(oldConfig);
      expect(readFileSync(join(target, 'assets/old-hash.js'), 'utf8')).toBe('cu');
      expect(readdirSync(target).filter((name) => name.startsWith('.config.json'))).toEqual([]);
    } finally {
      chmodSync(join(source, 'khoa'), 0o755);
      // GNU cp (Linux) để lại target/khoa quyền 000 khi chép hỏng; mở lại để chạy lại và dọn được (DM-43).
      if (existsSync(join(target, 'khoa'))) chmodSync(join(target, 'khoa'), 0o755);
    }
    expect(run().status).toBe(0);
    const first = listing(target);
    expect(run().status).toBe(0);
    expect(listing(target)).toEqual(first);
    expect(first).toEqual(['assets/', 'assets/app-1.js', 'config.json', 'index.html', 'khoa/', 'khoa/x']);
    expect(readFileSync(join(target, 'index.html'), 'utf8')).toBe('<!doctype html><title>web</title>');
    expect(config()).toEqual({ apiUrl: GOOD.API_URL, supportContactEmail: SUPPORT_EMAIL, companyTimezone: DEFAULT_TIMEZONE });
  });

  // `mv` giả: chỉ cho qua bước đặt config.json lần đầu (nguồn tên *.first), từ chối bước thay config.json cuối cùng.
  function pathWithFailingFinalMv(): string {
    const bin = join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'mv'), '#!/bin/sh\ncase $2 in *.first) exec /bin/mv "$@" ;; esac\nexit 1\n', { mode: 0o755 });
    return `${bin}:${process.env.PATH}`;
  }

  it('DM-43: bước thay config.json cuối cùng lỗi thì config.json cũ còn nguyên và không lấy config.json của bản build', () => {
    const oldConfig = '{"apiUrl":"https://cu.invalid","supportContactEmail":"cu"}';
    writeFileSync(join(target, 'config.json'), oldConfig);
    writeFileSync(join(source, 'config.json'), '{"apiUrl":"https://khac.invalid"}');
    expect(run({ PATH: pathWithFailingFinalMv() }).status).not.toBe(0);
    // /config.json không bao giờ vắng mặt (nếu vắng, Caddy trả index.html của SPA cho /config.json).
    expect(readFileSync(join(target, 'config.json'), 'utf8')).toBe(oldConfig);
    expect(readdirSync(target).filter((name) => name.startsWith('.config.json'))).toEqual([]);
  });

  it('DM-43: lần chạy đầu mà bước cuối lỗi thì config.json đã có từ trước khi bản web mới xuất hiện', () => {
    expect(run({ PATH: pathWithFailingFinalMv() }).status).not.toBe(0);
    expect(config()).toEqual({ apiUrl: GOOD.API_URL, supportContactEmail: SUPPORT_EMAIL, companyTimezone: DEFAULT_TIMEZONE });
    expect(readdirSync(target).filter((name) => name.startsWith('.config.json'))).toEqual([]);
  });

  it('DM-43: tệp cũ nằm sâu trong thư mục của bản web trước cũng bị bỏ, config.json cũ được thay đúng một lần', () => {
    mkdirSync(join(target, 'assets'));
    writeFileSync(join(target, 'assets/old-hash.js'), 'cu');
    writeFileSync(join(target, 'config.json'), '{"apiUrl":"https://cu.invalid"}');
    expect(run().status).toBe(0);
    expect(listing(target)).toEqual(['assets/', 'assets/app-1.js', 'config.json', 'index.html']);
    expect(config().apiUrl).toBe(GOOD.API_URL);
  });

  it('DM-43: lần chạy đầu (chưa có config.json) cũng sinh config.json và không để tệp tạm', () => {
    expect(existsSync(join(target, 'config.json'))).toBe(false);
    expect(run().status).toBe(0);
    expect(readdirSync(target).sort()).toEqual(['assets', 'config.json', 'index.html']);
  });

  it('DM-43: thư mục đích không an toàn thì từ chối, không xóa gì', () => {
    for (const unsafe of ['/', '', 'tuong-doi', `${target}/../target`, join(root, 'khong-ton-tai'), `${target}/`]) {
      const result = run({}, { target: unsafe });
      expect(result.status, JSON.stringify(unsafe)).not.toBe(0);
      expect(result.stderr, JSON.stringify(unsafe)).toContain('WEB_TARGET_DIR');
    }
    expect(existsSync(source)).toBe(true);
    // Đích trùng nguồn cũng bị từ chối, nếu không bước dọn sẽ xóa luôn bản build.
    const same = run({}, { target: source });
    expect(same.status).not.toBe(0);
    expect(existsSync(join(source, 'index.html'))).toBe(true);
  });

  it('DM-43: nguồn thiếu hoặc không có index.html thì từ chối và giữ nguyên bản web đang phục vụ', () => {
    writeFileSync(join(target, 'index.html'), 'dang-phuc-vu');
    rmSync(join(source, 'index.html'));
    const noIndex = run();
    expect(noIndex.status).not.toBe(0);
    expect(noIndex.stderr).toContain('WEB_SOURCE_DIR');
    const missing = run({}, { source: join(root, 'khong-ton-tai') });
    expect(missing.status).not.toBe(0);
    expect(readFileSync(join(target, 'index.html'), 'utf8')).toBe('dang-phuc-vu');
  });

  it('DM-43: thiếu một trong bốn biến thì thoát khác 0 (set -u, không có giá trị mặc định)', () => {
    for (const name of ['WEB_SOURCE_DIR', 'WEB_TARGET_DIR', 'API_URL', 'SUPPORT_CONTACT_EMAIL']) {
      const result = spawnSync('sh', [ENTRYPOINT], {
        encoding: 'utf8',
        timeout: 30_000,
        env: { PATH: process.env.PATH, ...GOOD, WEB_SOURCE_DIR: source, WEB_TARGET_DIR: target, [name]: undefined },
      });
      expect(result.status, name).not.toBe(0);
      expect(result.stderr, name).toContain(name);
      expect(result.stderr, name).toContain('chưa đặt');
    }
  });

  it('DM-43: lỗi giữa chừng không để chuỗi nhạy cảm trong thông báo (thông báo chỉ nêu tên biến)', () => {
    const result = run({ API_URL: 'https://user:pass-bi-mat@host.invalid"' });
    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).not.toContain('pass-bi-mat');
  });

  it('DM-43: script bật set -eu, không dùng eval và không chạy bằng quyền đặc biệt', () => {
    const text = readFileSync(ENTRYPOINT, 'utf8');
    const code = text
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    expect(text.split('\n')[0]).toBe('#!/bin/sh');
    expect(code).toMatch(/^set -eu$/m);
    expect(code).not.toMatch(/\beval\b/);
    expect(code).not.toMatch(/\bsudo\b|\bsource\b|\bcurl\b|\bwget\b/);
  });
});
