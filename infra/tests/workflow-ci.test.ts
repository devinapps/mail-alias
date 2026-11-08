import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// yaml được parse bằng đúng bản đã ghim ở apps/api (2.9.1), không phát sinh quyết định mới.

// Workflow `ci` (DSN-1/CMP-17, RZ-97, RZ-96, RZ-81, DEC-12; SPEC-4/R-02, R-05, R-20, R-21).
// Test chỉ đọc cấu trúc YAML; workflow chạy thật lần đầu khi có pull request trên GitHub.

const root = resolve(__dirname, '../..');
const workflowPath = resolve(root, '.github/workflows/ci.yml');

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
  [key: string]: unknown;
}
interface Job {
  name?: string;
  'runs-on'?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  env?: Record<string, unknown>;
  'timeout-minutes'?: number;
  steps: Step[];
  [key: string]: unknown;
}
interface Workflow {
  name?: string;
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  env?: Record<string, unknown>;
  jobs: Record<string, Job>;
  [key: string]: unknown;
}

const wf = parse(readFileSync(workflowPath, 'utf8')) as Workflow;
const jobs = Object.entries(wf.jobs);
const needsOf = (job: Job): string[] => (job.needs === undefined ? [] : [job.needs].flat());
const runs = (job: Job): string[] => job.steps.flatMap((s) => (s.run === undefined ? [] : [s.run]));
const runLines = (job: Job): string[] =>
  runs(job).flatMap((r) => r.split('\n').map((l) => l.trim()).filter((l) => l !== ''));
const indexOfRun = (job: Job, command: string): number =>
  job.steps.findIndex((s) => (s.run ?? '').split('\n').some((l) => l.trim() === command));

describe('workflow ci', () => {
  it('DSN-1/RZ-97 chạy ở mọi push (không lọc nhánh) và ở pull request', () => {
    expect(Object.keys(wf.on).sort()).toEqual(['pull_request', 'push']);
    // `push:` rỗng (null) nghĩa là mọi nhánh; bất kỳ bộ lọc nào cũng làm lọt push.
    expect(wf.on.push ?? null).toBeNull();
    expect(wf.on.pull_request ?? null).toBeNull();
  });

  it('SPEC-4/AC-59 job fresh-clone clone repo vào thư mục trống, pnpm install --frozen-lockfile, pnpm test:unit rồi chạy bản kê test hồi quy', () => {
    const job = wf.jobs['fresh-clone'];
    expect(job).toBeDefined();
    expect(job.steps[0].uses).toMatch(/^actions\/checkout@/);
    const lines = runLines(job);
    const clone = lines.findIndex((l) => /^git clone --no-local \. "?\$RUNNER_TEMP\/fresh"?$/.test(l));
    expect(clone).toBeGreaterThanOrEqual(0);
    // Mọi lệnh sau clone chạy trong bản clone mới, không trong checkout (không file nào chép tay).
    const freshSteps = job.steps.filter((s) => s.run !== undefined && !/git clone/.test(s.run));
    for (const s of freshSteps) {
      if (s.run !== 'corepack enable') expect(s['working-directory'], s.run).toBe('${{ runner.temp }}/fresh');
    }
    const order = ['pnpm install --frozen-lockfile', 'pnpm test:unit', 'node tools/regression-manifest/check.mjs'].map(
      (c) => indexOfRun(job, c),
    );
    expect(order[0]).toBeGreaterThan(0);
    expect(order[1]).toBeGreaterThan(order[0]);
    expect(order[2]).toBeGreaterThan(order[1]);
  });

  it('DSN-1/RZ-97 đúng sáu job: lint, typecheck, unit, fresh-clone, secret-scan, e2e', () => {
    expect(Object.keys(wf.jobs).sort()).toEqual(['e2e', 'fresh-clone', 'lint', 'secret-scan', 'typecheck', 'unit']);
    // Branch protection (TK-49) và `release` (TK-41) gọi job này theo tên `unit`.
    expect(wf.jobs.unit.name ?? 'unit').toBe('unit');
  });

  it('DSN-1/RZ-97 job unit bắt đầu bằng actions/checkout, rồi pnpm install --frozen-lockfile, rồi Vitest', () => {
    const unit = wf.jobs.unit;
    expect(unit.steps[0].uses).toMatch(/^actions\/checkout@/);
    const install = indexOfRun(unit, 'pnpm install --frozen-lockfile');
    const test = indexOfRun(unit, 'pnpm test:unit');
    expect(install).toBeGreaterThan(0);
    expect(test).toBeGreaterThan(install);
  });

  it('DSN-1/RZ-97 lint và typecheck cài bằng pnpm install --frozen-lockfile trước khi chạy', () => {
    for (const [id, command] of [
      ['lint', 'pnpm lint'],
      ['typecheck', 'pnpm typecheck'],
    ] as const) {
      const job = wf.jobs[id];
      expect(job.steps[0].uses, id).toMatch(/^actions\/checkout@/);
      const install = indexOfRun(job, 'pnpm install --frozen-lockfile');
      expect(install, id).toBeGreaterThan(0);
      expect(indexOfRun(job, command), id).toBeGreaterThan(install);
    }
  });

  it('DSN-1/RZ-97 mọi job cài phụ thuộc đều dùng đúng --frozen-lockfile, không có lệnh cài khác', () => {
    for (const [id, job] of jobs) {
      for (const line of runLines(job)) {
        if (/\b(pnpm|npm|yarn)\s+(install|i|ci|add)\b/.test(line)) {
          expect(line, id).toBe('pnpm install --frozen-lockfile');
        }
      }
    }
  });

  it('DSN-1/RZ-97 pnpm có mặt trước khi cài: corepack enable (đúng bản trong packageManager) đứng trước pnpm install', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { packageManager: string };
    expect(pkg.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
    for (const id of ['lint', 'typecheck', 'unit', 'e2e']) {
      const job = wf.jobs[id];
      const corepack = indexOfRun(job, 'corepack enable');
      expect(corepack, id).toBeGreaterThan(0);
      expect(corepack, id).toBeLessThan(indexOfRun(job, 'pnpm install --frozen-lockfile'));
    }
  });

  it('DSN-1/RZ-78 không job hay bước nào có continue-on-error, và không bước nào nuốt lỗi bằng "|| true"', () => {
    for (const [id, job] of jobs) {
      expect(job, id).not.toHaveProperty('continue-on-error');
      for (const step of job.steps) {
        expect(step, `${id}: ${step.name ?? step.uses ?? step.run}`).not.toHaveProperty('continue-on-error');
      }
      for (const line of runLines(job)) {
        expect(line, id).not.toMatch(/\|\|\s*(true|:|exit\s+0)\b/);
      }
    }
  });

  it('DSN-1/RZ-81 secret-scan lấy toàn bộ lịch sử (fetch-depth: 0) rồi chạy infra/scripts/secret-scan.sh', () => {
    const job = wf.jobs['secret-scan'];
    const checkout = job.steps[0];
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(checkout.with?.['fetch-depth']).toBe(0);
    expect(runLines(job)).toEqual(['infra/scripts/secret-scan.sh']);
    expect(job.steps).toHaveLength(2);
  });

  it('DSN-1/RZ-96 e2e của pull request chạy Chromium, WebKit, Firefox và 375 px: E2E_ALL_BROWSERS=1 cùng pnpm test:e2e', () => {
    const job = wf.jobs.e2e;
    const e2eStep = job.steps.findIndex((s) => s.run === 'pnpm test:e2e');
    expect(e2eStep).toBeGreaterThan(0);
    const env = { ...wf.env, ...job.env, ...job.steps[e2eStep].env };
    expect(String(env.E2E_ALL_BROWSERS)).toBe('1');
    // Cờ này chỉ có nghĩa khi playwright.config.ts bật đủ ba engine và bề rộng 375 px.
    const config = readFileSync(resolve(root, 'playwright.config.ts'), 'utf8');
    expect(config).toContain("process.env.E2E_ALL_BROWSERS === '1'");
    for (const project of ["name: 'w1280'", "name: 'webkit-w1280'", "name: 'firefox-w1280'", "name: 'w375'"]) {
      expect(config).toContain(project);
    }
  });

  it('DSN-1/RZ-96 e2e cài đủ ba engine của Playwright sau khi cài phụ thuộc và trước khi chạy', () => {
    const job = wf.jobs.e2e;
    expect(job.steps[0].uses).toMatch(/^actions\/checkout@/);
    const install = indexOfRun(job, 'pnpm install --frozen-lockfile');
    const browsers = indexOfRun(job, 'pnpm exec playwright install --with-deps chromium webkit firefox');
    const run = indexOfRun(job, 'pnpm test:e2e');
    expect(install).toBeGreaterThan(0);
    expect(browsers).toBeGreaterThan(install);
    expect(run).toBeGreaterThan(browsers);
  });

  it('DSN-1/RZ-97 e2e chỉ chạy sau job unit; needs trỏ tới job có thật và không có vòng', () => {
    expect(needsOf(wf.jobs.e2e)).toEqual(['unit']);
    for (const id of ['lint', 'typecheck', 'unit', 'secret-scan']) {
      expect(needsOf(wf.jobs[id]), id).toEqual([]);
    }
    for (const [, job] of jobs) {
      for (const need of needsOf(job)) expect(Object.keys(wf.jobs)).toContain(need);
    }
  });

  it('DSN-1/DEC-09 quyền tối thiểu: permissions cấp workflow chỉ contents: read, job không nâng quyền, không id-token', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
    for (const [id, job] of jobs) {
      expect(job.permissions, id).toBeUndefined();
    }
  });

  it('DSN-1/RZ-97 quyền tối thiểu và chuỗi cung ứng: mọi action ghim theo tag phiên bản lớn @v<N> hoặc commit SHA đủ 40 hex', () => {
    const uses = jobs.flatMap(([, job]) => job.steps.flatMap((s) => (s.uses === undefined ? [] : [s.uses])));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/^actions\/[a-z-]+@(v\d+|[0-9a-f]{40})$/);
  });

  it('DSN-1/RZ-97 mọi job có timeout-minutes dương, để một bước treo không chạy hết 6 giờ mặc định', () => {
    for (const [id, job] of jobs) {
      expect(typeof job['timeout-minutes'], id).toBe('number');
      expect(job['timeout-minutes'], id).toBeGreaterThan(0);
    }
  });

  it('DSN-1/RZ-97 quyền tối thiểu: mọi actions/checkout đặt persist-credentials: false', () => {
    for (const [id, job] of jobs) {
      const checkouts = job.steps.filter((s) => s.uses?.startsWith('actions/checkout@'));
      expect(checkouts.length, id).toBeGreaterThan(0);
      for (const checkout of checkouts) expect(checkout.with?.['persist-credentials'], id).toBe(false);
    }
  });

  it('DSN-1/RZ-97 mỗi job chạy trên ubuntu-latest và dùng Node 24 theo engines của package.json', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { engines: { node: string } };
    expect(pkg.engines.node).toBe('>=24');
    for (const [id, job] of jobs) {
      expect(job['runs-on'], id).toBe('ubuntu-latest');
    }
    for (const id of ['lint', 'typecheck', 'unit', 'e2e']) {
      const setup = wf.jobs[id].steps.find((s) => s.uses?.startsWith('actions/setup-node@'));
      expect(String(setup?.with?.['node-version']), id).toBe('24');
    }
  });
});
