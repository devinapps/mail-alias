import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// Workflow `release`, phần 1: push lên main tới event `built`. Phủ DSN-1/API-98, RZ-78, RZ-77, CMP-17, DM-36 và
// SPEC-4/R-01, R-02, R-04, R-05, R-14, R-20, R-21, R-22. Test chỉ đọc cấu trúc YAML; workflow chạy thật lần đầu khi có
// push lên main trên GitHub. Phần 2 (TK-42): deploy staging, bộ cô lập, UI e2e, smoke, `staging-ok`, `staging-failed`,
// cảnh báo. Phần deploy production và live-check là của TK-43.
//
// Lựa chọn của TK-41 (DSN-1 chưa chốt, ghi rõ để owner duyệt):
//   - Bảng `release` và `release_lock` nằm trong PostgreSQL production (DM-45) và `release`, `rollback`,
//     `rerun-live-check` giành CÙNG một dòng khóa (RZ-79, AC-96): nên mọi lệnh `release-state` chạy trên EC2
//     production với `--env=production`, qua role OIDC của GitHub Environment `production`.
//   - Job chạm AWS (begin, heartbeat-checks, build-push, record-built, end-on-failure) dùng `environment: production`.
//     Job cài phụ thuộc hay chạy mã của repo (secret-scan, unit) KHÔNG có id-token, environment, credentials, AWS_* hay
//     ssm-run: chúng `needs` job `heartbeat-checks` để mỗi giai đoạn vẫn mở đầu bằng heartbeat.
//   - Mẫu cho TK-42, TK-43: mỗi giai đoạn deploy staging dùng một job heartbeat (environment production, role production,
//     vì khóa nằm ở DB production) rồi job giai đoạn (environment staging, role staging): sub OIDC chỉ mang MỘT environment.

const root = resolve(__dirname, '../..');
const workflowPath = resolve(root, '.github/workflows/release.yml');

interface Step {
  name?: string;
  id?: string;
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
  if?: string;
  environment?: string | { name?: string };
  permissions?: Record<string, string>;
  env?: Record<string, unknown>;
  outputs?: Record<string, string>;
  'timeout-minutes'?: number;
  steps: Step[];
  [key: string]: unknown;
}
interface Workflow {
  name?: string;
  on: { push?: { branches?: string[] } | null } & Record<string, unknown>;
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
const allRunText = (): string => jobs.flatMap(([, job]) => runs(job)).join('\n');
const environmentOf = (job: Job): string | undefined =>
  typeof job.environment === 'string' ? job.environment : job.environment?.name;

// Mọi tổ tiên (needs bắc cầu) của một job.
function ancestors(id: string, seen = new Set<string>()): Set<string> {
  for (const need of needsOf(wf.jobs[id])) {
    if (!seen.has(need)) {
      seen.add(need);
      ancestors(need, seen);
    }
  }
  return seen;
}

// Lệnh API-97 của một bước: `release-state "$RUN_ID" <lệnh> ...` qua ssm-run.
const releaseStateCall = (command: string): RegExp =>
  new RegExp(`ssm-run\\.sh[^\\n]*--\\s+release-state\\s+"?\\$RUN_ID"?\\s+${command}\\b[^\\n]*`);
const isHeartbeat = (s: Step): boolean => releaseStateCall('heartbeat').test(s.run ?? '');
const heartbeatIndex = (job: Job): number => job.steps.findIndex(isHeartbeat);

// Các job giữ khóa sau `begin` (mỗi job bắt đầu bằng heartbeat), và `begin` chính nó.
// HOLDERS: job chạm AWS mà bước chạy đầu tiên là heartbeat. NO_AWS: job không chạm AWS, phải `needs` một job heartbeat.
const HEARTBEAT_JOBS = ['heartbeat-checks', 'heartbeat-deploy-staging', 'heartbeat-isolation', 'heartbeat-e2e', 'heartbeat-smoke'];
const HOLDERS = [...HEARTBEAT_JOBS, 'build-push', 'record-built', 'staging-ok', 'staging-failed'];
const NO_AWS = ['secret-scan', 'unit', 'isolation', 'e2e'];
// Job nhận role của Environment staging (deploy qua SSM lên EC2 staging, smoke): chỉ hai job này.
const STAGING_AWS = ['deploy-staging', 'smoke'];
const PRODUCTION_AWS = ['begin', ...HOLDERS, 'alert', 'end-on-failure'];
const AWS_JOBS = [...PRODUCTION_AWS, ...STAGING_AWS];
// Mọi job giai đoạn staging theo thứ tự chạy (heartbeat đứng trước giai đoạn của nó).
const STAGING_JOBS = [
  'heartbeat-deploy-staging',
  'deploy-staging',
  'heartbeat-isolation',
  'isolation',
  'heartbeat-e2e',
  'e2e',
  'heartbeat-smoke',
  'smoke',
];
const LOCK_JOBS = [
  'begin',
  'heartbeat-checks',
  'secret-scan',
  'unit',
  'build-push',
  'record-built',
  ...STAGING_JOBS,
  'staging-failed',
  'staging-ok',
];
// Job có điều kiện `if` rõ ràng (đặt failed, cảnh báo, nhả khóa): mọi job khác chạy theo `needs` mặc định (thành công trước mới chạy).
// Job heartbeat đứng trước mỗi job không chạm AWS.
const HEARTBEAT_OF: Record<string, string> = {
  'secret-scan': 'heartbeat-checks',
  unit: 'heartbeat-checks',
  isolation: 'heartbeat-isolation',
  e2e: 'heartbeat-e2e',
};
const CONDITIONAL = ['staging-failed', 'alert', 'end-on-failure'];
const SETUP_ACTIONS = /^(actions\/checkout|aws-actions\/configure-aws-credentials)@/;

describe('workflow release phần 1', () => {
  it('SPEC-4/AC-12 cấu hình thiếu cài đặt bắt buộc: job config-check chạy config-check trên tệp cấu hình của CẢ HAI môi trường, trước mọi job khác', () => {
    const job = wf.jobs['config-check'];
    expect(job).toBeDefined();
    expect(needsOf(job)).toEqual([]);
    expect(job.if).toBeUndefined();
    const lines = runLines(job);
    // config-check của TK-09 in tên cài đặt (ví dụ ops.mailbox: địa chỉ hộp thư vận hành) và thoát 1 khi thiếu.
    expect(lines.join('\n')).toContain('apps/api/dist/common/config/config-check.js');
    for (const env of ['staging', 'production']) {
      expect(lines.join('\n'), env).toMatch(new RegExp(`infra/config/(\\$env|${env})\\.yaml`));
    }
    expect(lines.join('\n')).toMatch(/for env in staging production/);
    // Lỗi của một môi trường không được nuốt: vòng lặp gom trạng thái rồi thoát bằng nó.
    expect(lines).toContain('exit "$status"');
  });

  it('SPEC-4/AC-12 config-check lỗi thì không artifact nào được build: không docker, không tải artifact, không bước nào chạm AWS', () => {
    const job = wf.jobs['config-check'];
    const text = JSON.stringify(job);
    expect(text).not.toMatch(/docker/);
    expect(text).not.toMatch(/upload-artifact|download-artifact/);
    expect(text).not.toMatch(/aws-actions|ssm-run|ecr/);
    // Biên dịch nguồn api để chạy CLI không phải artifact phát hành: không tag, không đẩy, không lưu.
    expect(job.environment).toBeUndefined();
    expect(job.permissions?.['id-token']).toBeUndefined();
  });

  it('SPEC-4/AC-12 config-check lỗi thì không lấy khóa và không tạo dòng release: không lệnh release-state nào trong job, và begin chỉ chạy sau nó', () => {
    expect(runs(wf.jobs['config-check']).join('\n')).not.toMatch(/release-state|heartbeat|begin|built/);
    expect(needsOf(wf.jobs.begin)).toEqual(['config-check']);
    // Không job nào ngoài config-check chạy được khi config-check lỗi, ngoại trừ end-on-failure (kiểm ở test riêng).
    for (const [id, job] of jobs) {
      if (id === 'config-check') continue;
      expect(ancestors(id).has('config-check'), id).toBe(true);
      if (!CONDITIONAL.includes(id)) expect(job.if, id).toBeUndefined();
    }
  });

  it('SPEC-4/AC-12 config-check lỗi thì không cảnh báo nào được gửi và lỗi chỉ hiện trên pipeline: end-on-failure bị bỏ qua khi begin bị bỏ qua, và workflow không có bước gửi cảnh báo', () => {
    const condition = wf.jobs['end-on-failure'].if ?? '';
    // begin bị bỏ qua (vì config-check lỗi) thì end-on-failure không chạy dù failure() là true.
    expect(condition).toContain("needs.begin.result != 'skipped'");
    expect(needsOf(wf.jobs['end-on-failure'])).toContain('begin');
    // Chỉ config-check bị cấm cảnh báo (TK-42 thêm job cảnh báo hợp lệ ở stage sau).
    expect(runs(wf.jobs['config-check']).join('\n')).not.toMatch(/alert|SendEmail|send-email|\bses\b|sendmail/i);
    for (const step of wf.jobs['config-check'].steps) expect(step.uses ?? '', step.name).not.toMatch(/mail|slack|notify/i);
  });

  it('SPEC-4/AC-117 cấu hình có địa chỉ hộp thư vận hành thì bước kiểm đạt và pipeline đi tiếp tới build: build-push chỉ có thể chạy sau config-check', () => {
    const chain = ancestors('build-push');
    expect(chain.has('config-check')).toBe(true);
    expect(needsOf(wf.jobs.begin)).toEqual(['config-check']);
    // Không có đường vòng: không job nào bỏ qua kết quả config-check bằng `if` hay continue-on-error.
    const job = wf.jobs['config-check'];
    expect(job).not.toHaveProperty('continue-on-error');
    for (const step of job.steps) expect(step).not.toHaveProperty('continue-on-error');
    expect(wf.jobs['build-push'].if).toBeUndefined();
    expect(wf.jobs.begin.if).toBeUndefined();
  });

  it('SPEC-4/AC-117 config-check chạy đúng CLI đã biên dịch: checkout, cài theo lockfile, build api rồi node config-check.js', () => {
    const job = wf.jobs['config-check'];
    expect(job.steps[0].uses).toMatch(/^actions\/checkout@/);
    const index = (cmd: string): number =>
      job.steps.findIndex((s) => (s.run ?? '').split('\n').some((l) => l.trim().startsWith(cmd)));
    const install = index('pnpm install --frozen-lockfile');
    const build = index('pnpm --filter @mail-alias/api build');
    const check = index('for env in staging production');
    expect(install).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(install);
    expect(check).toBeGreaterThan(build);
  });

  it('DSN-1/RZ-78 thứ tự job là một chuỗi needs: config-check, begin, heartbeat-checks, secret-scan, unit, build-push, record-built', () => {
    expect(Object.keys(wf.jobs).slice(0, 7)).toEqual([
      'config-check',
      'begin',
      'heartbeat-checks',
      'secret-scan',
      'unit',
      'build-push',
      'record-built',
    ]);
    expect(needsOf(wf.jobs['config-check'])).toEqual([]);
    expect(needsOf(wf.jobs.begin)).toEqual(['config-check']);
    expect(needsOf(wf.jobs['heartbeat-checks'])).toEqual(['begin']);
    expect(needsOf(wf.jobs['secret-scan'])).toEqual(['heartbeat-checks']);
    expect(needsOf(wf.jobs.unit)).toEqual(['heartbeat-checks', 'secret-scan']);
    expect(needsOf(wf.jobs['build-push'])).toEqual(['unit']);
    expect(needsOf(wf.jobs['record-built'])).toEqual(['build-push']);
    for (const [, job] of jobs) {
      for (const need of needsOf(job)) expect(Object.keys(wf.jobs)).toContain(need);
    }
  });

  it('DSN-1/RZ-78 không dùng concurrency của GitHub (nó hủy lần chờ cũ hơn thay vì từ chối), ở workflow lẫn job', () => {
    expect(wf).not.toHaveProperty('concurrency');
    for (const [id, job] of jobs) expect(job, id).not.toHaveProperty('concurrency');
    expect(readFileSync(workflowPath, 'utf8')).not.toMatch(/^\s*concurrency\s*:/m);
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

  it('DSN-1/RZ-78 job begin gọi release-state begin kind release kèm run_id của GitHub run, với môi trường production', () => {
    expect(wf.env?.RELEASE_ENV).toBe('production');
    const begin = wf.jobs.begin;
    expect(begin.env?.RUN_ID).toBe('${{ github.run_id }}');
    expect(begin.env?.INSTANCE_ID).toBe('${{ vars.EC2_INSTANCE_ID }}');
    const calls = runs(begin).flatMap((r) => r.match(releaseStateCall('begin')) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/begin\s+"?--env=\$RELEASE_ENV"?\s+"?--kind=release"?(\s|$)/);
    expect(calls[0]).toMatch(/--instance-id "\$INSTANCE_ID"/);
  });

  it('DSN-1/RZ-78 begin: EC2 chưa khởi tạo (mã 75) hiện thông báo rõ rồi vẫn lỗi; mọi mã khác truyền nguyên', () => {
    const text = runs(wf.jobs.begin).join('\n');
    expect(text).toMatch(/code=\$\?/);
    expect(text).toMatch(/\[ "\$code" -eq 75 \]/);
    expect(text).toMatch(/chưa khởi tạo/);
    expect(text).toContain('exit "$code"');
  });

  it('DSN-1/RZ-78 mỗi job chạm AWS sau begin bắt đầu bằng heartbeat: chỉ checkout và nhận role trước nó, không bước nào khác', () => {
    for (const id of HOLDERS) {
      const job = wf.jobs[id];
      const at = heartbeatIndex(job);
      expect(at, id).toBeGreaterThan(0);
      expect(job.steps.slice(0, at).every((s) => s.run === undefined && SETUP_ACTIONS.test(s.uses ?? '')), id).toBe(true);
      expect(job.steps.slice(0, at).some((s) => s.uses?.startsWith('aws-actions/configure-aws-credentials@')), id).toBe(true);
      expect(runs(job).filter((r) => releaseStateCall('heartbeat').test(r)), id).toHaveLength(1);
      expect(job.env?.RUN_ID, id).toBe('${{ github.run_id }}');
      expect(job.env?.INSTANCE_ID, id).toBe('${{ vars.EC2_INSTANCE_ID }}');
      const call = (runs(job).join('\n').match(releaseStateCall('heartbeat')) ?? [''])[0];
      expect(call, id).toMatch(/heartbeat\s+"?--env=\$RELEASE_ENV"?(\s|$)/);
    }
  });

  it('DSN-1/RZ-78 mỗi job heartbeat (heartbeat-checks và các heartbeat của giai đoạn staging) chỉ có checkout, nhận role và heartbeat: không cài phụ thuộc, không chạy mã của repo', () => {
    for (const id of HEARTBEAT_JOBS) {
      const job = wf.jobs[id];
      expect(job, id).toBeDefined();
      expect(job.steps, id).toHaveLength(3);
      expect(job.steps[0].uses, id).toMatch(/^actions\/checkout@/);
      expect(job.steps[1].uses, id).toMatch(/^aws-actions\/configure-aws-credentials@/);
      expect(isHeartbeat(job.steps[2]), id).toBe(true);
      expect(JSON.stringify(job), id).not.toMatch(/pnpm|npm|corepack|setup-node|docker/);
      expect(environmentOf(job), id).toBe('production');
    }
  });

  it('DSN-1/RZ-78 job không chạm AWS (secret-scan, unit) needs job heartbeat-checks và không có id-token, environment, credentials, AWS_* hay ssm-run', () => {
    for (const id of NO_AWS) {
      const job = wf.jobs[id];
      expect(needsOf(job), id).toContain(HEARTBEAT_OF[id]);
      expect(job.environment, id).toBeUndefined();
      expect(job.permissions?.['id-token'], id).toBeUndefined();
      expect(job.permissions ?? { contents: 'read' }, id).toEqual({ contents: 'read' });
      const text = JSON.stringify(job);
      expect(text, id).not.toMatch(/id-token|configure-aws-credentials|amazon-ecr-login|ssm-run|release-state|AWS_|vars\.|secrets\./);
      expect(job.env ?? {}, id).toEqual({});
    }
  });

  it('DSN-1/RZ-78 end-on-failure KHÔNG có heartbeat (có chủ ý: heartbeat bị từ chối sẽ chặn việc nhả khóa) và đi qua checkout, nhận role, end', () => {
    const job = wf.jobs['end-on-failure'];
    expect(job.steps.some(isHeartbeat)).toBe(false);
    expect(JSON.stringify(job.steps)).not.toMatch(/heartbeat/);
    expect(job.steps.map((s) => s.uses?.split('@')[0] ?? 'run')).toEqual(['actions/checkout', 'aws-actions/configure-aws-credentials', 'run']);
  });

  it('DSN-1/RZ-78 job end-on-failure có if: failure() || cancelled(), needs mọi job đã lấy khóa, và gọi end với run_id', () => {
    const job = wf.jobs['end-on-failure'];
    expect(job.if).toMatch(/failure\(\)/);
    expect(job.if).toMatch(/cancelled\(\)/);
    expect(job.if).toMatch(/\(failure\(\) \|\| cancelled\(\)\)/);
    expect([...needsOf(job)].sort()).toEqual([...LOCK_JOBS].sort());
    const calls = runs(job).flatMap((r) => r.match(releaseStateCall('end')) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/end\s+"?--env=\$RELEASE_ENV"?(\s|$)/);
    expect(job.env?.RUN_ID).toBe('${{ github.run_id }}');
    expect(job.steps[0].uses).toMatch(/^actions\/checkout@/);
    // Chỉ end-on-failure và các job đã dùng release-state mới gọi release-state.
    for (const [id, other] of jobs) {
      if (!LOCK_JOBS.includes(id) && id !== 'end-on-failure') expect(runs(other).join('\n'), id).not.toMatch(/release-state/);
    }
  });

  it('DSN-1/RZ-78 begin, heartbeat và end dùng cùng một --env (RELEASE_ENV) và không job nào hạ khóa trừ end-on-failure', () => {
    const calls = jobs.flatMap(([id, job]) => runs(job).flatMap((r) => (r.match(/release-state[^\n]*/g) ?? []).map((c) => [id, c] as const)));
    expect(calls.length).toBeGreaterThanOrEqual(HOLDERS.length + 2); // begin, các job giữ khóa, end
    for (const [id, call] of calls) {
      if (/\s(built|run_staging)\s/.test(call)) continue; // event built và run_staging không nhận --env
      expect(call, id).toMatch(/"?--env=\$RELEASE_ENV"?/);
    }
    for (const [id, call] of calls) {
      if (/\send\s/.test(call)) expect(id).toBe('end-on-failure');
    }
  });

  it('DSN-1/RZ-78 mọi job chạm AWS đặt environment production (role OIDC riêng), trừ deploy-staging và smoke dùng staging; chỉ các job đó có id-token: write', () => {
    for (const [id, job] of jobs) {
      if (!AWS_JOBS.includes(id)) {
        expect(environmentOf(job), id).toBeUndefined();
        continue;
      }
      expect(environmentOf(job), id).toBe(STAGING_AWS.includes(id) ? 'staging' : 'production');
      expect(job.permissions, id).toEqual({ contents: 'read', 'id-token': 'write' });
      const creds = job.steps.find((s) => s.uses?.startsWith('aws-actions/configure-aws-credentials@'));
      expect(creds?.with?.['role-to-assume'], id).toBe('${{ vars.AWS_OIDC_ROLE_ARN }}');
      expect(creds?.with?.['aws-region'], id).toBe('${{ vars.AWS_REGION }}');
    }
  });

  it('DSN-1/API-98 chạy khi push lên main và chỉ vậy: không pull_request, không workflow_dispatch', () => {
    expect(Object.keys(wf.on)).toEqual(['push']);
    expect(wf.on.push?.branches).toEqual(['main']);
  });

  it('DSN-1/API-98 các stage đúng thứ tự: config-check, secret-scan, unit, build và push ECR trong build-push, rồi event built', () => {
    const build = wf.jobs['build-push'];
    const lines = runLines(build);
    const at = (cmd: RegExp): number => lines.findIndex((l) => cmd.test(l));
    expect(at(/^docker build\b/)).toBeGreaterThanOrEqual(0);
    expect(at(/^docker push\b/)).toBeGreaterThan(at(/^docker build\b/));
    const built = runs(wf.jobs['record-built']).join('\n');
    expect(built).toMatch(releaseStateCall('built'));
    expect(runs(wf.jobs.unit).join('\n')).toContain('pnpm test:unit');
    expect(runs(wf.jobs['secret-scan']).join('\n')).toContain('infra/scripts/secret-scan.sh');
    const sscan = wf.jobs['secret-scan'].steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(sscan?.with?.['fetch-depth']).toBe(0);
  });

  it('DSN-1/API-98 build image đúng một lần, với RELEASE_VERSION là git SHA của commit, tag là git SHA (DM-36), từ Dockerfile của repo', () => {
    const builds = jobs.flatMap(([id, job]) => runLines(job).filter((l) => /\bdocker\s+(build|buildx|image\s+build)\b/.test(l)).map((l) => [id, l] as const));
    expect(builds).toHaveLength(1);
    const [id, line] = builds[0];
    expect(id).toBe('build-push');
    // Chỉ một --build-arg và nó là git SHA: docker build chạy phụ thuộc trong container cô lập, không nhận env của host,
    // nên credentials và token OIDC của job không vào image hay bước RUN.
    expect([...line.matchAll(/--build-arg\s+"?([^\s"]+)/g)].map((m) => m[1])).toEqual(['RELEASE_VERSION=$VERSION_ID']);
    expect(line).not.toMatch(/AWS_|TOKEN|--secret|--ssh/);
    expect(line).toContain('-f infra/docker/Dockerfile');
    expect(line).toMatch(/-t "\$IMAGE_REPOSITORY:\$VERSION_ID"/);
    expect(wf.jobs['build-push'].env?.VERSION_ID).toBe('${{ github.sha }}');
    expect(line.trim().endsWith(' .')).toBe(true);
    expect(wf.jobs['build-push'].steps[0].uses).toMatch(/^actions\/checkout@/);
  });

  it('DSN-1/API-98 push ECR rồi nhận diện bản bằng image digest (DM-36), không tag latest ở bất kỳ đâu', () => {
    expect(readFileSync(workflowPath, 'utf8')).not.toMatch(/:latest\b|\blatest\b.*docker|docker.*\blatest\b/);
    const job = wf.jobs['build-push'];
    const text = runs(job).join('\n');
    expect(text).toMatch(/docker push "\$IMAGE_REPOSITORY:\$VERSION_ID"/);
    // Duyệt mọi RepoDigests và lọc theo tiền tố kho ảnh, không lấy phần tử đầu.
    expect(text).toContain('{{range .RepoDigests}}');
    expect(text).not.toMatch(/index \.RepoDigests/);
    expect(text).toContain('"$IMAGE_REPOSITORY@"*');
    expect(text).toMatch(/\^sha256:\[0-9a-f\]\{64\}\$/);
    expect(text).toMatch(/digest=\$digest" >> "\$GITHUB_OUTPUT"/);
    const login = job.steps.find((s) => s.uses?.startsWith('aws-actions/amazon-ecr-login@'));
    expect(login).toBeDefined();
    expect(job.steps.indexOf(login as Step)).toBeGreaterThan(heartbeatIndex(job));
    // `steps` không có trong ngữ cảnh env của job: kho ảnh đặt ở env của từng bước.
    expect(job.env?.IMAGE_REPOSITORY).toBeUndefined();
    for (const name of ['build', 'push']) {
      const step = job.steps.find((s) => s.name === name);
      expect(step?.env?.IMAGE_REPOSITORY, name).toBe('${{ steps.ecr.outputs.registry }}/${{ vars.ECR_REPOSITORY }}');
    }
  });

  it('DSN-1/API-98 event built sau push: release-state <run_id> built --version-id=<git sha> --digest=<digest của job build-push>, in release_id vào GITHUB_OUTPUT', () => {
    const job = wf.jobs['record-built'];
    expect(job.env?.DIGEST).toBe('${{ needs.build-push.outputs.digest }}');
    expect(job.env?.VERSION_ID).toBe('${{ github.sha }}');
    const call = (runs(job).join('\n').match(releaseStateCall('built')) ?? [''])[0];
    expect(call).toMatch(/built\s+"?--version-id=\$VERSION_ID"?\s+"?--digest=\$DIGEST"?(\s|\)|$)/);
    const text = runs(job).join('\n');
    expect(text).toMatch(/\^sha256:\[0-9a-f\]\{64\}\$/);
    expect(text).toMatch(/release_id=/);
    expect(text).toMatch(/>> "\$GITHUB_OUTPUT"/);
    // Đúng một dòng release_id=<uuid> mới được nhận.
    expect(text).toMatch(/\[0-9a-f\]\{8\}-/);
    expect(heartbeatIndex(job)).toBeLessThan(job.steps.findIndex((s) => releaseStateCall('built').test(s.run ?? '')));
  });

  it('DSN-1/API-98 chỗ nối cho TK-42, TK-43: outputs digest, image_repository của build-push và release_id, version_id, digest của record-built', () => {
    expect(Object.keys(wf.jobs['build-push'].outputs ?? {}).sort()).toEqual(['digest', 'image_repository']);
    expect(wf.jobs['build-push'].outputs?.digest).toBe('${{ steps.push.outputs.digest }}');
    expect(Object.keys(wf.jobs['record-built'].outputs ?? {}).sort()).toEqual(['digest', 'release_id', 'version_id']);
    expect(wf.jobs['record-built'].outputs?.release_id).toBe('${{ steps.built.outputs.release_id }}');
    expect(wf.jobs['record-built'].outputs?.digest).toBe('${{ needs.build-push.outputs.digest }}');
    expect(wf.jobs['record-built'].outputs?.version_id).toBe('${{ github.sha }}');
  });

  it('DSN-1/API-98 quyền tối thiểu: permissions cấp workflow chỉ contents: read, id-token: write chỉ ở job nhận role OIDC', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
    expect(wf.jobs['config-check'].permissions).toBeUndefined();
    for (const [id, job] of jobs) {
      if (AWS_JOBS.includes(id)) expect(job.permissions?.['id-token'], id).toBe('write');
      else expect(job.permissions?.['id-token'], id).toBeUndefined();
      for (const [scope, level] of Object.entries(job.permissions ?? {})) {
        expect(['contents', 'id-token'], id).toContain(scope);
        expect(level, id).toMatch(/^(read|write)$/);
        if (scope === 'contents') expect(level, id).toBe('read');
      }
    }
  });

  it('DSN-1/API-98 chuỗi cung ứng: mọi action ghim theo tag phiên bản lớn @v<N> hoặc commit SHA đủ 40 hex', () => {
    const uses = jobs.flatMap(([, job]) => job.steps.flatMap((s) => (s.uses === undefined ? [] : [s.uses])));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/^(actions|aws-actions)\/[a-z-]+@(v\d+|[0-9a-f]{40})$/);
  });

  it('DSN-1/API-98 chuỗi cung ứng: mọi action aws-actions/* (nơi nhận token OIDC) ghim SHA 40 hex kèm comment # vX.Y.Z', () => {
    const awsUses = jobs.flatMap(([, job]) => job.steps.filter((s) => s.uses?.startsWith('aws-actions/')).map((s) => s.uses as string));
    expect(awsUses.length).toBeGreaterThan(0);
    for (const u of awsUses) expect(u).toMatch(/^aws-actions\/[a-z-]+@[0-9a-f]{40}$/);
    const lines = readFileSync(workflowPath, 'utf8').split('\n').filter((l) => l.includes('uses: aws-actions/'));
    expect(lines).toHaveLength(awsUses.length);
    for (const line of lines) expect(line).toMatch(/uses: aws-actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });

  it('DSN-1/API-98 mọi job có timeout-minutes dương, persist-credentials: false ở mọi checkout, chạy trên ubuntu-latest', () => {
    for (const [id, job] of jobs) {
      expect(typeof job['timeout-minutes'], id).toBe('number');
      expect(job['timeout-minutes'], id).toBeGreaterThan(0);
      expect(job['runs-on'], id).toBe('ubuntu-latest');
      const checkouts = job.steps.filter((s) => s.uses?.startsWith('actions/checkout@'));
      expect(checkouts.length, id).toBeGreaterThan(0);
      for (const checkout of checkouts) expect(checkout.with?.['persist-credentials'], id).toBe(false);
    }
  });

  it('DSN-1/API-98 bí mật và token không vào log: không set -x, không echo bí mật, không ${{ secrets.* }} trong run, không in biến môi trường', () => {
    const text = allRunText();
    expect(text).not.toMatch(/set\s+-[a-z]*x|xtrace/);
    expect(text).not.toMatch(/\$\{\{\s*secrets\./);
    expect(text).not.toMatch(/\b(printenv|env\s*\||export\s+-p)\b|^\s*env\s*$/m);
    expect(text).not.toMatch(/echo[^\n]*(TOKEN|SECRET|PASSWORD|AWS_)/i);
    expect(text).not.toMatch(/docker login|--password|get-login-password/);
    // Không biểu thức ${{ }} nào (vars, secrets, github.sha...) nội suy thẳng vào run: giá trị đi qua env của job hay bước.
    for (const [id, job] of jobs) {
      for (const line of runLines(job)) {
        expect(line, id).not.toMatch(/\$\{\{/);
      }
    }
    // Không giá trị cứng của AWS: tài khoản, ARN, instance id đến từ vars.
    const source = readFileSync(workflowPath, 'utf8');
    expect(source).not.toMatch(/arn:aws|\b\d{12}\b|\bi-[0-9a-f]{8,17}\b/);
    expect(source).not.toMatch(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}\b/);
  });

  // ---- Phần 2 (TK-42): deploy staging, bộ cô lập, UI e2e, smoke, tổng hợp, đặt failed, cảnh báo ----
  // Thứ tự giai đoạn staging và job heartbeat của từng giai đoạn. Kiểm theo TỔ TIÊN (needs bắc cầu), không theo đẳng thức
  // `needs` hay thứ tự khai báo, để TK-43 thêm job mà không phải sửa test này.
  const STAGES = ['deploy-staging', 'isolation', 'e2e', 'smoke'];
  const PREVIOUS_OF: Record<string, string> = {
    'deploy-staging': 'record-built',
    isolation: 'deploy-staging',
    e2e: 'isolation',
    smoke: 'e2e',
  };

  it('SPEC-4/AC-05 bước staging lỗi thì các bước sau không chạy: mỗi giai đoạn có heartbeat của nó và giai đoạn trước trong tổ tiên, và không job staging nào đứng sau chính nó', () => {
    for (const stage of STAGES) {
      const beat = `heartbeat-${stage}`;
      expect(Object.keys(wf.jobs), stage).toContain(beat);
      expect(ancestors(stage).has(beat), `${stage} sau ${beat}`).toBe(true);
      expect(ancestors(stage).has(PREVIOUS_OF[stage]), `${stage} sau ${PREVIOUS_OF[stage]}`).toBe(true);
    }
    expect(needsOf(wf.jobs['deploy-staging'])).toContain('build-push');
    const chain = ['record-built', ...STAGING_JOBS, 'staging-ok'];
    for (let later = 1; later < chain.length; later++) {
      for (let earlier = 0; earlier < later; earlier++) {
        expect(ancestors(chain[later]).has(chain[earlier]), `${chain[later]} sau ${chain[earlier]}`).toBe(true);
        // Không vòng và không đảo chiều: job trước không có job sau trong tổ tiên.
        expect(ancestors(chain[earlier]).has(chain[later]), `${chain[earlier]} không sau ${chain[later]}`).toBe(false);
      }
    }
    for (const id of chain) expect(ancestors(id).has(id), id).toBe(false);
  });

  it('SPEC-4/AC-05 job giai đoạn và bước lỗi dừng chuỗi: không if, không continue-on-error, không always() ở job giai đoạn; chỉ staging-failed, alert, end-on-failure có điều kiện', () => {
    for (const [id, job] of jobs) {
      if (CONDITIONAL.includes(id)) {
        expect(job.if, id).toMatch(/failure\(\)/);
        continue;
      }
      expect(job.if, id).toBeUndefined();
      expect(job, id).not.toHaveProperty('continue-on-error');
      for (const step of job.steps) {
        expect(step, `${id}: ${step.name ?? step.uses ?? step.run}`).not.toHaveProperty('continue-on-error');
        expect(step.if, `${id}: ${step.name ?? step.uses}`).toBeUndefined();
      }
    }
    expect(readFileSync(workflowPath, 'utf8')).not.toMatch(/\balways\(\)/);
  });

  it('SPEC-4/AC-05 bản phát hành ở failed: staging-failed chạy khi record-built thành công và có bước staging thất bại, gọi run_staging --staging-ok=false của release_id', () => {
    const job = wf.jobs['staging-failed'];
    expect([...needsOf(job)].sort()).toEqual(['record-built', ...STAGING_JOBS].sort());
    expect(job.if).toMatch(/^failure\(\) && needs\.record-built\.result == 'success' && \(/);
    for (const id of STAGING_JOBS) expect(job.if, id).toContain(`needs.${id}.result == 'failure'`);
    expect(job.if).not.toMatch(/cancelled\(\)|always\(\)/);
    expect(job.env?.RELEASE_ID).toBe('${{ needs.record-built.outputs.release_id }}');
    expect(job.env?.RUN_ID).toBe('${{ github.run_id }}');
    const calls = runs(job).flatMap((r) => r.match(/ssm-run\.sh[^\n]*run_staging[^\n]*/g) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/--\s+release-state\s+"\$RUN_ID"\s+"\$RELEASE_ID"\s+run_staging\s+--staging-ok=false$/);
    // Nhả khóa (end) phải sau khi đặt failed: end-on-failure needs staging-failed.
    expect(needsOf(wf.jobs['end-on-failure'])).toContain('staging-failed');
    expect(runs(wf.jobs['staging-failed']).join('\n')).not.toMatch(/--staging-ok=true|alert/);
  });

  it('SPEC-4/AC-05 chỉ một job gửi cảnh báo: đúng một job alert gọi pipeline-alert, needs mọi job trước nó và chỉ chạy khi có job thất bại và begin không bị bỏ qua', () => {
    const senders = jobs.filter(([, job]) => /pipeline-alert/.test(runs(job).join('\n'))).map(([id]) => id);
    expect(senders).toEqual(['alert']);
    for (const [id, job] of jobs) {
      if (id !== 'alert') expect(JSON.stringify(job), id).not.toMatch(/pipeline-alert|SendEmail|send-email|sendmail/i);
    }
    const job = wf.jobs.alert;
    const expected = Object.keys(wf.jobs).filter((id) => !['alert', 'end-on-failure'].includes(id));
    expect([...needsOf(job)].sort()).toEqual(expected.sort());
    expect(job.if).toMatch(/\bfailure\(\)/);
    expect(job.if).toContain("needs.begin.result != 'skipped'");
    expect(job.if).not.toMatch(/always\(\)/);
    // Số lần gọi trong job: đúng một lệnh pipeline-alert.
    const calls = runs(job).flatMap((r) => r.match(/ssm-run\.sh[^\n]*pipeline-alert[^\n]*/g) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/--\s+pipeline-alert\s+"\$RUN_ID"\s+"--env=\$RELEASE_ENV"\s+"--stage=\$stage"(\s|$)/);
    expect(environmentOf(job)).toBe('production');
    expect(job.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    // Alert nằm sau staging-failed để release đã ở failed trước khi cảnh báo.
    expect(needsOf(job)).toContain('staging-failed');
  });

  it('SPEC-4/AC-05 nội dung cảnh báo không lấy từ dữ liệu không tin cậy: chỉ run_id, --env và tên job cố định rút từ kết quả needs; không github.event, head_commit hay tên nhánh', () => {
    const job = wf.jobs.alert;
    const text = JSON.stringify(job);
    expect(text).not.toMatch(/github\.event|head_commit|github\.head_ref|github\.ref_name|inputs\.|pull_request|steps\.[a-z-]+\.outputs|outputs\./);
    for (const [name, value] of Object.entries(job.env ?? {})) {
      if (name.startsWith('RESULT_')) expect(value, name).toMatch(/^\$\{\{ needs\.[a-z0-9-]+\.result \}\}$/);
    }
    const resultNames = Object.keys(job.env ?? {}).filter((n) => n.startsWith('RESULT_'));
    expect(resultNames.length).toBeGreaterThanOrEqual(STAGING_JOBS.length);
    expect(job.env?.RUN_ID).toBe('${{ github.run_id }}');
    for (const line of runLines(job)) expect(line).not.toMatch(/\$\{\{/);
  });

  it('SPEC-4/AC-05 staging-ok đặt run_staging --staging-ok=true chỉ sau smoke, và là chỗ nối cho TK-43 với outputs release_id, version_id, digest, image_repository', () => {
    const job = wf.jobs['staging-ok'];
    for (const id of ['smoke', 'record-built', 'build-push']) expect(needsOf(job), id).toContain(id);
    expect(job.if).toBeUndefined();
    for (const id of STAGING_JOBS) expect(ancestors('staging-ok').has(id), id).toBe(true);
    const calls = jobs.flatMap(([id, j]) => runs(j).flatMap((r) => (r.match(/--staging-ok=true[^\n]*/g) ?? []).map(() => id)));
    expect(calls).toEqual(['staging-ok']);
    const call = (runs(job).join('\n').match(/ssm-run\.sh[^\n]*run_staging[^\n]*/) ?? [''])[0];
    expect(call).toMatch(/--\s+release-state\s+"\$RUN_ID"\s+"\$RELEASE_ID"\s+run_staging\s+--staging-ok=true$/);
    expect(job.env?.RELEASE_ID).toBe('${{ needs.record-built.outputs.release_id }}');
    expect(job.outputs).toEqual({
      release_id: '${{ needs.record-built.outputs.release_id }}',
      version_id: '${{ needs.record-built.outputs.version_id }}',
      digest: '${{ needs.record-built.outputs.digest }}',
      image_repository: '${{ needs.build-push.outputs.image_repository }}',
    });
    expect(heartbeatIndex(job)).toBeLessThan(job.steps.findIndex((s) => /run_staging/.test(s.run ?? '')));
  });

  it('DSN-1/RZ-77 chỉ deploy-staging và smoke dùng Environment staging (role staging); heartbeat và tổng hợp dùng production vì khóa nằm ở DB production; job production (nếu có, TK-43) phải sau staging-ok', () => {
    for (const [id, job] of jobs) {
      if (STAGING_AWS.includes(id)) expect(environmentOf(job), id).toBe('staging');
      else expect(environmentOf(job) === 'staging', id).toBe(false);
    }
    for (const id of [...HEARTBEAT_JOBS, 'staging-ok', 'staging-failed', 'alert']) expect(environmentOf(wf.jobs[id]), id).toBe('production');
    // Job có tên production (TK-43 thêm) phải đứng sau job tổng hợp staging: không đưa lên production khi staging chưa đạt.
    for (const id of Object.keys(wf.jobs).filter((name) => /production/.test(name))) {
      expect(ancestors(id).has('staging-ok'), id).toBe(true);
    }
    // Một job không dùng cả hai role: job Environment staging không gọi release-state.
    for (const id of STAGING_AWS) expect(runs(wf.jobs[id]).join('\n'), id).not.toMatch(/release-state|\$RELEASE_ENV/);
  });

  it('DSN-1/RZ-77 deploy-staging chỉ checkout, nhận role staging và chạy ssm-run remote-deploy: không cài phụ thuộc; digest lấy từ needs.build-push.outputs.digest, --migrate=yes, gói cấu hình từ --repo-root', () => {
    const job = wf.jobs['deploy-staging'];
    expect(job.steps.map((s) => s.uses?.split('@')[0] ?? 'run')).toEqual(['actions/checkout', 'aws-actions/configure-aws-credentials', 'run']);
    expect(JSON.stringify(job)).not.toMatch(/pnpm|npm|corepack|setup-node|docker/);
    expect(job.env?.DIGEST).toBe('${{ needs.build-push.outputs.digest }}');
    expect(job.env?.IMAGE_REPOSITORY).toBe('${{ needs.build-push.outputs.image_repository }}');
    expect(job.env?.INSTANCE_ID).toBe('${{ vars.EC2_INSTANCE_ID }}');
    const text = runs(job).join('\n');
    const call = (text.match(/ssm-run\.sh[^\n]*remote-deploy[^\n]*/) ?? [''])[0];
    expect(call).toMatch(/--env staging\b/);
    expect(call).toMatch(/--repo-root "\$GITHUB_WORKSPACE"/);
    expect(call).toMatch(/--\s+remote-deploy\s+"--image=\$IMAGE_REPOSITORY@\$DIGEST"/);
    expect(call).toMatch(/--migrate=yes$/);
    expect(call).not.toMatch(/--migrate=no/);
    // Digest sai dạng thì không gọi SSM.
    expect(text).toMatch(/\^sha256:\[0-9a-f\]\{64\}\$/);
  });

  it('DSN-1/RZ-90 bộ cô lập alias là job bắt buộc: isolation chạy pnpm test:isolation sau khi cài theo lockfile, nằm trước smoke và staging-ok, không credentials', () => {
    const job = wf.jobs.isolation;
    const lines = runLines(job);
    expect(lines).toContain('pnpm install --frozen-lockfile');
    expect(lines).toContain('pnpm test:isolation');
    expect(lines.indexOf('pnpm test:isolation')).toBeGreaterThan(lines.indexOf('pnpm install --frozen-lockfile'));
    for (const id of ['smoke', 'staging-ok']) expect(ancestors(id).has('isolation'), id).toBe(true);
    expect(job).not.toHaveProperty('continue-on-error');
    expect(job.if).toBeUndefined();
  });

  it('DSN-1/RZ-96 UI e2e chạy trên Chromium, WebKit, Firefox và 375 px (E2E_ALL_BROWSERS=1) như ci.yml, trên runner, không credentials; bắt buộc trước smoke', () => {
    const job = wf.jobs.e2e;
    const lines = runLines(job);
    expect(lines).toContain('pnpm install --frozen-lockfile');
    expect(lines).toContain('pnpm exec playwright install --with-deps chromium webkit firefox');
    const step = job.steps.find((s) => s.run === 'pnpm test:e2e');
    expect(step?.env).toEqual({ E2E_ALL_BROWSERS: '1' });
    expect(ancestors('smoke').has('e2e')).toBe(true);
    expect(needsOf(wf.jobs.smoke)).toContain('e2e');
  });

  it('DSN-1/API-98 smoke gọi infra/scripts/smoke-staging.sh với role staging, sau e2e; script thiếu thì job thất bại (fail-closed) với thông báo cố định', () => {
    const job = wf.jobs.smoke;
    expect(job.steps.map((s) => s.uses?.split('@')[0] ?? 'run')).toEqual(['actions/checkout', 'aws-actions/configure-aws-credentials', 'run']);
    expect(JSON.stringify(job)).not.toMatch(/pnpm|npm|corepack|setup-node|docker/);
    const text = runs(job).join('\n');
    expect(text).toMatch(/\[ ! -x infra\/scripts\/smoke-staging\.sh \]/);
    expect(text).toMatch(/exit 1/);
    expect(text).toMatch(/^infra\/scripts\/smoke-staging\.sh --instance-id "\$INSTANCE_ID" --env staging --region "\$AWS_REGION"$/m);
    expect(needsOf(job)).toEqual(expect.arrayContaining(['heartbeat-smoke', 'e2e']));
  });

  it('DSN-1/API-98 các giai đoạn đúng thứ tự: build-push, record-built, deploy staging, isolation, e2e, smoke, staging-ok', () => {
    const order = ['build-push', 'record-built', 'deploy-staging', 'isolation', 'e2e', 'smoke', 'staging-ok'];
    for (let i = 1; i < order.length; i++) expect(ancestors(order[i]).has(order[i - 1]), order[i]).toBe(true);
  });

  it('DSN-1/API-98 mỗi job giai đoạn staging có job heartbeat riêng đứng trước (cùng chuỗi needs); job cài phụ thuộc không chứa heartbeat hay thông tin AWS', () => {
    for (const stage of ['deploy-staging', 'isolation', 'e2e', 'smoke']) {
      const beat = `heartbeat-${stage}`;
      expect(needsOf(wf.jobs[stage]), stage).toContain(beat);
      expect(isHeartbeat(wf.jobs[beat].steps[2]), beat).toBe(true);
    }
    for (const id of ['isolation', 'e2e']) expect(JSON.stringify([wf.jobs[id].steps, wf.jobs[id].env, wf.jobs[id].permissions]), id).not.toMatch(/heartbeat|release-state|id-token|AWS_/);
  });

  describe('chạy thật đoạn run bằng bash với lệnh giả', () => {
    const UUID = '0a1b2c3d-1111-2222-3333-444455556666';
    const DIGEST = `sha256:${'a'.repeat(64)}`;
    const stepRun = (job: string, step: string): string => {
      const found = wf.jobs[job].steps.find((s) => s.name === step);
      expect(found?.run, `${job}/${step}`).toBeDefined();
      return found?.run as string;
    };
    // Chạy đoạn run như GitHub (`bash -e`), trong thư mục tạm có `infra/scripts/ssm-run.sh` và `docker` giả.
    function execute(script: string, env: Record<string, string>, fake: { ssmOut?: string; ssmExit?: number; inspect?: string; smoke?: number; smokeMode?: number }) {
      const dir = mkdtempSync(resolve(tmpdir(), 'release-wf-'));
      try {
        mkdirSync(resolve(dir, 'infra/scripts'), { recursive: true });
        mkdirSync(resolve(dir, 'bin'));
        writeFileSync(resolve(dir, 'ssm-out'), fake.ssmOut ?? '');
        writeFileSync(resolve(dir, 'inspect-out'), fake.inspect ?? '');
        writeFileSync(resolve(dir, 'infra/scripts/ssm-run.sh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/ssm-calls"\ncat "${dir}/ssm-out"\nexit ${fake.ssmExit ?? 0}\n`);
        if (fake.smoke !== undefined) {
          writeFileSync(resolve(dir, 'infra/scripts/smoke-staging.sh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/smoke-calls"\nexit ${fake.smoke}\n`);
          chmodSync(resolve(dir, 'infra/scripts/smoke-staging.sh'), fake.smokeMode ?? 0o755);
        }
        writeFileSync(resolve(dir, 'bin/docker'), `#!/bin/sh\nif [ "$1" = inspect ]; then cat "${dir}/inspect-out"; fi\nexit 0\n`);
        chmodSync(resolve(dir, 'infra/scripts/ssm-run.sh'), 0o755);
        chmodSync(resolve(dir, 'bin/docker'), 0o755);
        const output = resolve(dir, 'github-output');
        writeFileSync(output, '');
        const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', script], {
          cwd: dir,
          encoding: 'utf8',
          env: {
            PATH: `${resolve(dir, 'bin')}:/usr/bin:/bin`,
            GITHUB_OUTPUT: output,
            RELEASE_ENV: 'production',
            RUN_ID: '1234567890',
            INSTANCE_ID: 'i-0123456789abcdef0',
            AWS_REGION: 'eu-west-1',
            ...env,
          },
        });
        const lines = (name: string): string[] => {
          try {
            return readFileSync(resolve(dir, name), 'utf8').split('\n').filter((l) => l !== '');
          } catch {
            return [];
          }
        };
        return {
          status: result.status,
          written: readFileSync(output, 'utf8'),
          calls: lines('ssm-calls'),
          smokeCalls: lines('smoke-calls'),
          stderr: result.stderr + result.stdout,
        };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    const built = (ssmOut: string, ssmExit = 0, digest = DIGEST) =>
      execute(stepRun('record-built', 'built'), { VERSION_ID: 'b'.repeat(40), DIGEST: digest }, { ssmOut, ssmExit });

    it('DSN-1/API-98 record-built: đúng MỘT dòng release_id=<uuid> được ghi vào GITHUB_OUTPUT, dòng lạ khác bị bỏ qua', () => {
      expect(built(`release_id=${UUID}\n`)).toMatchObject({ status: 0, written: `release_id=${UUID}\n` });
      expect(built(`lưu ý\nrelease_id=${UUID}\nlock_kind=release\n`)).toMatchObject({ status: 0, written: `release_id=${UUID}\n` });
    });

    it('DSN-1/API-98 record-built: hai dòng release_id=, không có dòng, hoặc không phải uuid thì thất bại và KHÔNG ghi gì', () => {
      const other = '99999999-1111-2222-3333-444455556666';
      for (const out of [`release_id=${UUID}\nrelease_id=${other}\n`, 'noise\n', '', 'release_id=khong-phai-uuid\n', `release_id=${UUID.toUpperCase()}\n`, `release_id=${UUID}x\n`]) {
        const result = built(out);
        expect(result.status, JSON.stringify(out)).not.toBe(0);
        expect(result.written, JSON.stringify(out)).toBe('');
      }
    });

    it('DSN-1/API-98 record-built: ssm-run lỗi hoặc digest không hợp lệ thì thất bại và KHÔNG ghi gì', () => {
      const failed = built(`release_id=${UUID}\n`, 1);
      expect(failed.status).not.toBe(0);
      expect(failed.written).toBe('');
      const bad = built(`release_id=${UUID}\n`, 0, 'sha256:xyz');
      expect(bad.status).not.toBe(0);
      expect(bad.written).toBe('');
    });

    const IMAGE = '111111111111.dkr.ecr.eu-west-1.amazonaws.com/mail-alias';
    const push = (inspect: string) =>
      execute(stepRun('build-push', 'push'), { IMAGE_REPOSITORY: IMAGE, VERSION_ID: 'b'.repeat(40) }, { inspect });

    it('DSN-1/API-98 build-push: digest lấy từ RepoDigests thuộc kho ảnh của mình dù không đứng đầu danh sách', () => {
      const other = `sha256:${'c'.repeat(64)}`;
      const result = push(`example.com/other@${other}\n${IMAGE}@${DIGEST}\n`);
      expect(result).toMatchObject({ status: 0, written: `digest=${DIGEST}\nimage_repository=${IMAGE}\n` });
    });

    it('DSN-1/API-98 build-push: không có digest của kho ảnh mình, hoặc digest sai dạng, thì thất bại và KHÔNG ghi gì', () => {
      for (const inspect of ['', `example.com/other@${DIGEST}\n`, `${IMAGE}@sha256:zz\n`]) {
        const result = push(inspect);
        expect(result.status, JSON.stringify(inspect)).not.toBe(0);
        expect(result.written, JSON.stringify(inspect)).toBe('');
      }
    });

    // ---- Phần 2 (TK-42): chạy thật các bước run với ssm-run và smoke giả ----
    const SSM = '--instance-id i-0123456789abcdef0';
    const REGION = '--region eu-west-1';

    it('DSN-1/RZ-77 deploy-staging: ssm-run remote-deploy với --env staging, image repo@digest, --repo-root, vị trí log, --migrate=yes (không đụng RELEASE_ENV của production)', () => {
      const result = execute(
        stepRun('deploy-staging', 'deploy'),
        { GITHUB_WORKSPACE: '/work', IMAGE_REPOSITORY: IMAGE, DIGEST, LOG_GROUP: '/staging/mail-alias', SUPPORT_CONTACT: 'ho-tro' },
        {},
      );
      expect(result.status).toBe(0);
      expect(result.calls).toEqual([
        `${SSM} --env staging ${REGION} --repo-root /work -- remote-deploy --image=${IMAGE}@${DIGEST} --aws-region=eu-west-1 --log-group=/staging/mail-alias --support-contact=ho-tro --migrate=yes`,
      ]);
    });

    it('DSN-1/RZ-77 deploy-staging: digest sai dạng thì thất bại và KHÔNG gọi ssm-run; ssm-run lỗi thì job lỗi', () => {
      const env = { GITHUB_WORKSPACE: '/work', IMAGE_REPOSITORY: IMAGE, LOG_GROUP: '/staging/mail-alias', SUPPORT_CONTACT: 'ho-tro' };
      for (const digest of ['', 'sha256:xyz', `sha256:${'A'.repeat(64)}`, `${DIGEST}x`]) {
        const result = execute(stepRun('deploy-staging', 'deploy'), { ...env, DIGEST: digest }, {});
        expect(result.status, digest).not.toBe(0);
        expect(result.calls, digest).toEqual([]);
      }
      expect(execute(stepRun('deploy-staging', 'deploy'), { ...env, DIGEST }, { ssmExit: 1 }).status).not.toBe(0);
    });

    it('DSN-1/API-98 smoke: gọi infra/scripts/smoke-staging.sh với instance, env staging, region; mã thoát của script là mã của job', () => {
      const ok = execute(stepRun('smoke', 'smoke'), {}, { smoke: 0 });
      expect(ok.status).toBe(0);
      expect(ok.smokeCalls).toEqual([`${SSM} --env staging ${REGION}`]);
      const bad = execute(stepRun('smoke', 'smoke'), {}, { smoke: 3 });
      expect(bad.status).toBe(3);
    });

    it('DSN-1/API-98 smoke fail-closed: script chưa tồn tại (PLAN-5/TK-29 chưa cấp) thì job thất bại với thông báo cố định, không bỏ qua', () => {
      const result = execute(stepRun('smoke', 'smoke'), {}, {});
      expect(result.status).toBe(1);
      expect(result.smokeCalls).toEqual([]);
      expect(result.stderr).toContain('::error::thiếu hoặc không có quyền thực thi infra/scripts/smoke-staging.sh');
    });

    it('DSN-1/API-98 smoke fail-closed: script có nhưng không có quyền thực thi thì job thất bại với cùng thông báo (khớp điều kiện -x), không chạy script', () => {
      const result = execute(stepRun('smoke', 'smoke'), {}, { smoke: 0, smokeMode: 0o644 });
      expect(result.status).toBe(1);
      expect(result.smokeCalls).toEqual([]);
      expect(result.stderr).toContain('::error::thiếu hoặc không có quyền thực thi infra/scripts/smoke-staging.sh');
    });

    const staged = (job: string, step: string, releaseId = UUID, ssmExit = 0) =>
      execute(stepRun(job, step), { RELEASE_ID: releaseId }, { ssmExit });

    it('SPEC-4/AC-05 staging-failed: đặt run_staging --staging-ok=false cho release_id của run; release_id sai dạng thì thất bại và không gọi ssm-run', () => {
      const result = staged('staging-failed', 'failed');
      expect(result.status).toBe(0);
      expect(result.calls).toEqual([`${SSM} --env production ${REGION} -- release-state 1234567890 ${UUID} run_staging --staging-ok=false`]);
      for (const bad of ['', 'khong-phai-uuid', UUID.toUpperCase(), `${UUID}x`]) {
        const r = staged('staging-failed', 'failed', bad);
        expect(r.status, bad).not.toBe(0);
        expect(r.calls, bad).toEqual([]);
      }
      expect(staged('staging-failed', 'failed', UUID, 1).status).not.toBe(0);
    });

    it('SPEC-4/AC-05 staging-ok: đặt run_staging --staging-ok=true cho release_id; release_id sai dạng thì thất bại và không gọi ssm-run', () => {
      const result = staged('staging-ok', 'passed');
      expect(result.status).toBe(0);
      expect(result.calls).toEqual([`${SSM} --env production ${REGION} -- release-state 1234567890 ${UUID} run_staging --staging-ok=true`]);
      for (const bad of ['', 'khong-phai-uuid', `${UUID}x`]) {
        const r = staged('staging-ok', 'passed', bad);
        expect(r.status, bad).not.toBe(0);
        expect(r.calls, bad).toEqual([]);
      }
    });

    const results = (over: Record<string, string>): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const name of Object.keys(wf.jobs.alert.env ?? {})) if (name.startsWith('RESULT_')) env[name] = 'success';
      return { ...env, ...over };
    };
    const alertCall = (stage: string) => `${SSM} --env production ${REGION} -- pipeline-alert 1234567890 --env=production --stage=${stage}`;

    it('SPEC-4/AC-05 alert: gửi đúng một lệnh pipeline-alert, --stage là job lỗi đầu tiên theo thứ tự chạy (bước 2 lỗi, các bước sau bị bỏ qua)', () => {
      const second = execute(stepRun('alert', 'alert'), results({ RESULT_ISOLATION: 'failure', RESULT_E2E: 'skipped', RESULT_SMOKE: 'skipped' }), {});
      expect(second.status).toBe(0);
      expect(second.calls).toEqual([alertCall('isolation')]);
      const first = execute(stepRun('alert', 'alert'), results({ RESULT_UNIT: 'failure', RESULT_DEPLOY_STAGING: 'skipped' }), {});
      expect(first.calls).toEqual([alertCall('unit')]);
      // Hai job lỗi: vẫn đúng một cảnh báo, nêu bước đầu tiên.
      const both = execute(stepRun('alert', 'alert'), results({ RESULT_E2E: 'failure', RESULT_STAGING_FAILED: 'failure' }), {});
      expect(both.calls).toEqual([alertCall('e2e')]);
    });

    it('SPEC-4/AC-05 alert: không job nào ghi failure (bị hủy) thì tên bước là unknown; ssm-run lỗi thì job alert lỗi (cảnh báo không gửi được hiện trên pipeline)', () => {
      const unknown = execute(stepRun('alert', 'alert'), results({ RESULT_SMOKE: 'cancelled' }), {});
      expect(unknown.calls).toEqual([alertCall('unknown')]);
      const failed = execute(stepRun('alert', 'alert'), results({ RESULT_SMOKE: 'failure' }), { ssmExit: 1 });
      expect(failed.status).not.toBe(0);
      expect(failed.stderr).toContain('::error::');
      // Thông báo nêu bước lỗi (tên job từ danh sách cố định) để người trực biết cảnh báo nào không gửi được.
      expect(failed.stderr).toContain('stage=smoke');
      expect(failed.stderr).not.toContain('i-0123456789abcdef0');
    });
  });
});
