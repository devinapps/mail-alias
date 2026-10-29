import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// Workflow `rollback` và `rerun-live-check` (workflow_dispatch): PLAN-1/TK-44. Phủ DSN-1/RZ-79, DSN-1/API-99 và
// SPEC-4/R-02, R-03 (AC-91, AC-109, AC-110). Test đọc cấu trúc YAML và chạy thật từng bước `run` bằng bash với ssm-run, git và
// sleep giả (cùng kiểu workflow-release.test.ts); workflow chạy thật lần đầu khi Operator kích hoạt trên GitHub.
//
// Lựa chọn của TK-44 (đề xuất ở Notes TK-41, chờ owner xác nhận): cả hai workflow dùng GitHub Environment `production-manual`
// (có người duyệt, DSN-1/API-99) cho mọi job trừ hai job nhả khóa (`finish`, `end-on-failure`), dùng `production` (không người
// duyệt, như workflow `release`): `end` chỉ xóa khóa của chính run, nên không được để việc nhả khóa chờ duyệt. YAML không cho
// đặt tên environment ở một chỗ chung nên mỗi job ghi tên đó; test đọc tên từ hai hằng dưới đây, đổi tên thì sửa hằng cùng các
// thuộc tính `environment:`.
const ENVIRONMENT = 'production-manual';
const RELEASE_ENVIRONMENT = 'production';
const RELEASING_JOBS = ['finish', 'end-on-failure'];
const environmentFor = (id: string): string => (RELEASING_JOBS.includes(id) ? RELEASE_ENVIRONMENT : ENVIRONMENT);

const root = resolve(__dirname, '../..');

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
  on: { workflow_dispatch?: { inputs?: Record<string, { required?: boolean; type?: string }> } | null } & Record<string, unknown>;
  permissions?: Record<string, string>;
  env?: Record<string, unknown>;
  jobs: Record<string, Job>;
  [key: string]: unknown;
}

const UUID = '0a1b2c3d-1111-2222-3333-444455556666';
const OTHER_UUID = '99999999-1111-2222-3333-444455556666';
const DIGEST = `sha256:${'a'.repeat(64)}`;
const VERSION = 'b'.repeat(40);
const IMAGE = '111111111111.dkr.ecr.eu-west-1.amazonaws.com/mail-alias';
const SSM = '--instance-id i-0123456789abcdef0';
const REGION = '--region eu-west-1';
const SETUP_ACTIONS = /^(actions\/checkout|aws-actions\/configure-aws-credentials)@/;

function load(file: string) {
  const text = readFileSync(resolve(root, '.github/workflows', file), 'utf8');
  const wf = parse(text) as Workflow;
  const jobs = Object.entries(wf.jobs);
  const needsOf = (job: Job): string[] => (job.needs === undefined ? [] : [job.needs].flat());
  const runs = (job: Job): string[] => job.steps.flatMap((s) => (s.run === undefined ? [] : [s.run]));
  const allRuns = (): string => jobs.flatMap(([, job]) => runs(job)).join('\n');
  const environmentOf = (job: Job): string | undefined => (typeof job.environment === 'string' ? job.environment : job.environment?.name);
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
  const stepRun = (job: string, step: string): string => {
    const found = wf.jobs[job].steps.find((s) => s.name === step);
    expect(found?.run, `${job}/${step}`).toBeDefined();
    return found?.run as string;
  };

  // Chạy đoạn run như GitHub (`bash -e`), trong thư mục tạm có `infra/scripts/ssm-run.sh`, `git` và `sleep` giả.
  function execute(
    script: string,
    env: Record<string, string>,
    fake: { ssmOut?: string; ssmExit?: number; ssmExits?: number[]; head?: string } = {},
  ) {
    const dir = mkdtempSync(resolve(tmpdir(), 'rollback-wf-'));
    try {
      mkdirSync(resolve(dir, 'infra/scripts'), { recursive: true });
      mkdirSync(resolve(dir, 'bin'));
      writeFileSync(resolve(dir, 'ssm-out'), fake.ssmOut ?? '');
      writeFileSync(resolve(dir, 'ssm-exits'), (fake.ssmExits ?? []).join('\n'));
      writeFileSync(
        resolve(dir, 'infra/scripts/ssm-run.sh'),
        `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/ssm-calls"\ncat "${dir}/ssm-out"\nn=$(wc -l < "${dir}/ssm-calls")\ncode=$(sed -n "$(( n ))p" "${dir}/ssm-exits")\nexit "\${code:-${fake.ssmExit ?? 0}}"\n`,
      );
      writeFileSync(resolve(dir, 'bin/sleep'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/sleep-calls"\nexit 0\n`);
      writeFileSync(resolve(dir, 'bin/git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/git-calls"\nprintf '%s\\n' '${fake.head ?? ''}'\nexit 0\n`);
      for (const file of ['infra/scripts/ssm-run.sh', 'bin/sleep', 'bin/git']) chmodSync(resolve(dir, file), 0o755);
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
        sleeps: lines('sleep-calls'),
        gitCalls: lines('git-calls'),
        stderr: result.stderr + result.stdout,
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return { text, wf, jobs, needsOf, runs, allRuns, environmentOf, ancestors, releaseStateCall, isHeartbeat, stepRun, execute };
}

type Loaded = ReturnType<typeof load>;

// Kiểm chung của hai workflow: kích hoạt tay, không concurrency, không continue-on-error, environment có người duyệt, mẫu
// heartbeat/OIDC/end của RZ-78, không giá trị cứng, chuỗi cung ứng.
function commonSuite(l: Loaded, kind: 'rollback' | 'rerun_live_check', input: string, lockJobs: string[], chain: string[]) {
  const { wf, jobs, needsOf, runs, environmentOf, ancestors, releaseStateCall, isHeartbeat, text } = l;
  const AWS_JOBS = [...lockJobs, 'end-on-failure'];

  it(`DSN-1/API-99 chỉ kích hoạt tay (workflow_dispatch) với đúng input ${input} bắt buộc: không push, không pull_request, không schedule`, () => {
    expect(Object.keys(wf.on)).toEqual(['workflow_dispatch']);
    const inputs = wf.on.workflow_dispatch?.inputs ?? {};
    expect(Object.keys(inputs)).toEqual([input]);
    expect(inputs[input]).toMatchObject({ required: true, type: 'string' });
  });

  it('DSN-1/RZ-79 không concurrency (nó hủy lần chờ cũ hơn thay vì từ chối), không continue-on-error, không nuốt lỗi bằng "|| true"', () => {
    expect(wf).not.toHaveProperty('concurrency');
    for (const [id, job] of jobs) {
      expect(job, id).not.toHaveProperty('concurrency');
      expect(job, id).not.toHaveProperty('continue-on-error');
      for (const step of job.steps) expect(step, `${id}/${step.name}`).not.toHaveProperty('continue-on-error');
    }
    expect(l.allRuns()).not.toMatch(/\|\|\s*true\b/);
  });

  it(`DSN-1/API-99 environment: mọi job chạm AWS dùng đúng một environment (${ENVIRONMENT} có người duyệt; riêng finish và end-on-failure dùng ${RELEASE_ENVIRONMENT} để nhả khóa không chờ duyệt) và chỉ chúng có id-token: write`, () => {
    for (const id of AWS_JOBS) {
      expect(environmentOf(wf.jobs[id]), id).toBe(environmentFor(id));
      expect(wf.jobs[id].permissions, id).toEqual({ contents: 'read', 'id-token': 'write' });
      const uses = wf.jobs[id].steps.map((s) => s.uses ?? '');
      expect(uses.some((u) => /^aws-actions\/configure-aws-credentials@/.test(u)), id).toBe(true);
    }
    for (const [id, job] of jobs) {
      if (AWS_JOBS.includes(id)) continue;
      expect(job.environment, id).toBeUndefined();
      expect(job.permissions?.['id-token'], id).toBeUndefined();
      expect(JSON.stringify(job), id).not.toMatch(/aws-actions|ssm-run|AWS_|vars\./);
    }
    expect(wf.permissions).toEqual({ contents: 'read' });
    // Giá trị theo môi trường lấy từ biến của Environment, không viết cứng.
    for (const id of AWS_JOBS) {
      const step = wf.jobs[id].steps.find((s) => /configure-aws-credentials/.test(s.uses ?? ''));
      expect(step?.with?.['role-to-assume'], id).toBe('${{ vars.AWS_OIDC_ROLE_ARN }}');
      expect(step?.with?.['aws-region'], id).toBe('${{ vars.AWS_REGION }}');
      expect(wf.jobs[id].env?.INSTANCE_ID, id).toBe('${{ vars.EC2_INSTANCE_ID }}');
    }
  });

  it(`DSN-1/RZ-79 việc nhả khóa không chờ duyệt: đúng finish và end-on-failure dùng environment ${RELEASE_ENVIRONMENT}, mọi job chạm AWS khác dùng ${ENVIRONMENT}`, () => {
    const releasing = jobs.filter(([, job]) => environmentOf(job) === RELEASE_ENVIRONMENT).map(([id]) => id);
    expect(releasing.sort()).toEqual([...RELEASING_JOBS].sort());
    for (const id of AWS_JOBS.filter((job) => !RELEASING_JOBS.includes(job))) expect(environmentOf(wf.jobs[id]), id).toBe(ENVIRONMENT);
    // Hai job nhả khóa chỉ gọi `end` (không event, không heartbeat): dùng environment không duyệt không mở thêm quyền đổi trạng thái.
    for (const id of RELEASING_JOBS) {
      expect(runs(wf.jobs[id]).join('\n'), id).toMatch(/release-state "\$RUN_ID" end /);
      expect(runs(wf.jobs[id]).join('\n'), id).not.toMatch(/rollback|rerun_live_check|remote-deploy|live-check|heartbeat/);
    }
  });

  it(`DSN-1/RZ-79 thứ tự job là một chuỗi needs: ${chain.join(', ')}`, () => {
    for (let i = 1; i < chain.length; i++) expect(ancestors(chain[i]).has(chain[i - 1]), `${chain[i]} sau ${chain[i - 1]}`).toBe(true);
    expect(needsOf(wf.jobs[chain[0]])).toEqual([]);
    expect(needsOf(wf.jobs.begin)).toEqual(['check-input']);
    for (const [id, job] of jobs) {
      if (id === 'end-on-failure') continue;
      expect(job.if, id).toBeUndefined();
    }
  });

  it(`DSN-1/RZ-79 begin lấy khóa kind ${kind} kèm run_id với --env=$RELEASE_ENV (production); mã 75 (EC2 chưa khởi tạo) hiện thông báo rồi vẫn lỗi`, () => {
    const begin = wf.jobs.begin;
    const calls = runs(begin).flatMap((r) => r.match(releaseStateCall('begin')) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/--env "\$RELEASE_ENV"[^\n]*-- release-state "\$RUN_ID" begin "--env=\$RELEASE_ENV" --kind=[a-z_]+/);
    expect(calls[0]).toContain(`--kind=${kind}`);
    expect(wf.env?.RELEASE_ENV).toBe('production');
    expect(begin.env?.RUN_ID).toBe('${{ github.run_id }}');
    expect(begin.steps.some(isHeartbeat)).toBe(false);
    const step = begin.steps.find((s) => s.name === 'begin') as Step;
    const code = (n: number) => l.execute(step.run as string, {}, { ssmExit: n });
    expect(code(0)).toMatchObject({ status: 0, calls: [`${SSM} --env production ${REGION} -- release-state 1234567890 begin --env=production --kind=${kind}`] });
    expect(code(1).status).toBe(1);
    const initial = code(75);
    expect(initial.status).toBe(75);
    expect(initial.stderr).toContain('::error::EC2 chưa khởi tạo');
  });

  it('DSN-1/RZ-79 mỗi job giữ khóa sau begin bắt đầu bằng heartbeat: chỉ checkout và nhận role trước nó, không bước nào khác', () => {
    for (const id of lockJobs.filter((job) => job !== 'begin' && job !== 'finish')) {
      const job = wf.jobs[id];
      const index = job.steps.findIndex(isHeartbeat);
      expect(index, id).toBeGreaterThanOrEqual(0);
      expect(job.steps.slice(0, index).every((s) => SETUP_ACTIONS.test(s.uses ?? '')), id).toBe(true);
      expect(job.env?.RUN_ID, id).toBe('${{ github.run_id }}');
    }
  });

  it('DSN-1/RZ-79 end ở job cuối của đường thành công: finish needs mọi job giữ khóa, gọi end --env, không heartbeat, là bước cuối', () => {
    const job = wf.jobs.finish;
    expect(job).toBeDefined();
    expect(job.if).toBeUndefined();
    expect([...needsOf(job)].sort()).toEqual(lockJobs.filter((id) => !['begin', 'finish'].includes(id)).sort());
    expect(environmentOf(job)).toBe(RELEASE_ENVIRONMENT);
    for (const id of lockJobs.filter((name) => name !== 'finish')) expect(ancestors('finish').has(id), id).toBe(true);
    for (const [id, other] of jobs) {
      if (id !== 'end-on-failure') expect(needsOf(other), id).not.toContain('finish');
    }
    const calls = runs(job).flatMap((r) => r.match(releaseStateCall('end')) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/--env "\$RELEASE_ENV"[^\n]*-- release-state "\$RUN_ID" end "--env=\$RELEASE_ENV"$/);
    expect(job.steps.some(isHeartbeat)).toBe(false);
    const result = l.execute(l.stepRun('finish', 'end'), {}, {});
    expect(result).toMatchObject({ status: 0, calls: [`${SSM} --env production ${REGION} -- release-state 1234567890 end --env=production`] });
    expect(l.execute(l.stepRun('finish', 'end'), {}, { ssmExit: 1 }).status).not.toBe(0);
  });

  it('DSN-1/RZ-79 lỗi hay hủy cũng gọi end: end-on-failure có if (failure() || cancelled()) && begin không bị bỏ qua, needs mọi job giữ khóa, không heartbeat', () => {
    const job = wf.jobs['end-on-failure'];
    expect(job.if).toBe("(failure() || cancelled()) && needs.begin.result != 'skipped'");
    expect([...needsOf(job)].sort()).toEqual([...lockJobs].sort());
    expect(job.steps.some(isHeartbeat)).toBe(false);
    expect(job.steps.map((s) => s.uses?.split('@')[0] ?? 'run')).toEqual(['actions/checkout', 'aws-actions/configure-aws-credentials', 'run']);
    const calls = runs(job).flatMap((r) => r.match(releaseStateCall('end')) ?? []);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/-- release-state "\$RUN_ID" end "--env=\$RELEASE_ENV"$/);
    const result = l.execute(l.stepRun('end-on-failure', 'end'), {}, {});
    expect(result.calls).toEqual([`${SSM} --env production ${REGION} -- release-state 1234567890 end --env=production`]);
    // check-input lỗi thì begin bị bỏ qua: end-on-failure không chạy, không có khóa để nhả.
    expect(needsOf(wf.jobs.begin)).toEqual(['check-input']);
  });

  it('DSN-1/RZ-79 check-input không chạm AWS và chặn trước begin: không lấy khóa khi input sai', () => {
    const job = wf.jobs['check-input'];
    expect(job.steps).toHaveLength(1);
    expect(runs(job).join('\n')).not.toMatch(/release-state|ssm-run/);
    const step = l.stepRun('check-input', 'check-input');
    const run = (value: string) => l.execute(step, { [input.toUpperCase()]: value });
    expect(run(UUID)).toMatchObject({ status: 0, calls: [] });
    for (const bad of ['', 'khong-phai-uuid', UUID.toUpperCase(), `${UUID}x`, `x${UUID}`, `${UUID}\n${UUID}`, `${UUID}; echo`]) {
      const result = run(bad);
      expect(result.status, JSON.stringify(bad)).not.toBe(0);
      expect(result.stderr, JSON.stringify(bad)).toContain('::error::');
    }
    expect(job.env?.[input.toUpperCase()]).toBe(`\${{ inputs.${input} }}`);
  });

  it('DSN-1/API-99 không cảnh báo, không gọi workflow khác, không đổi trạng thái ngoài sự kiện của mình: không pipeline-alert, deploy_production, run_staging, built, abandon', () => {
    const text = l.allRuns();
    expect(text).not.toMatch(/pipeline-alert|deploy_production|run_staging|\bbuilt\b|abandon/);
    expect(JSON.stringify(wf)).not.toMatch(/workflow_call|workflow_run|gh workflow|repository_dispatch/);
  });

  it('DSN-1/API-99 an toàn: input chỉ đi qua env, không ${{ }} trong run, không set -x, không bí mật, không ARN, instance id hay email viết cứng', () => {
    for (const [id, job] of jobs) {
      for (const step of job.steps) expect(step.run ?? '', `${id}/${step.name}`).not.toContain('${{');
    }
    expect(l.allRuns()).not.toMatch(/set\s+-[a-z]*x|secrets\./);
    expect(text).not.toMatch(/secrets\./);
    expect(text).not.toMatch(/arn:aws|\bi-[0-9a-f]{8,}\b|[A-Za-z0-9._-]+@[A-Za-z0-9-]+\.[a-z]{2,}|\b\d{12}\b/);
  });

  it('DSN-1/API-99 chuỗi cung ứng: action ghim @v<N> hay SHA 40 hex; aws-actions ghim SHA kèm # vX.Y.Z; job có timeout, ubuntu-latest, persist-credentials: false', () => {
    for (const [id, job] of jobs) {
      expect(job['runs-on'], id).toBe('ubuntu-latest');
      expect(job['timeout-minutes'], id).toBeGreaterThan(0);
      for (const step of job.steps) {
        if (step.uses === undefined) continue;
        expect(step.uses, `${id}/${step.uses}`).toMatch(/^[\w.-]+\/[\w.-]+@(v\d+|[0-9a-f]{40})$/);
        if (step.uses.startsWith('actions/checkout')) expect(step.with?.['persist-credentials'], id).toBe(false);
      }
    }
    expect(text.split('\n').filter((line) => /uses: aws-actions\//.test(line)).every((line) => /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line.trim()))).toBe(true);
  });
}

describe('workflow rollback', { timeout: 60000 }, () => {
  const l = load('rollback.yml');
  const { wf, needsOf, runs, stepRun, execute, environmentOf } = l;

  commonSuite(l, 'rollback', 'target_release_id', ['begin', 'rollback', 'deploy', 'live-check', 'finish'], ['check-input', 'begin', 'rollback', 'deploy', 'live-check', 'finish']);

  const rollbackStep = () => stepRun('rollback', 'rollback');
  const rollbackOut = (id = UUID, version = VERSION, digest = DIGEST) =>
    `from_state=live_check_failed\nto_state=rolled_back\nrestored_release_id=${id}\nrestored_version_id=${version}\nrestored_digest=${digest}\n`;
  const rollbackRun = (ssmOut: string, ssmExit = 0, target = UUID) => execute(rollbackStep(), { TARGET_RELEASE_ID: target }, { ssmOut, ssmExit });

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) rollback từ "live, kiểm lỗi": event rollback chạy với release_id đích trên máy production, ghi release_id, version_id, digest của bản được khôi phục vào outputs', () => {
    const result = rollbackRun(rollbackOut());
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([`${SSM} --env production ${REGION} -- release-state 1234567890 ${UUID} rollback`]);
    expect(result.written).toBe(`release_id=${UUID}\nversion_id=${VERSION}\ndigest=${DIGEST}\n`);
    expect(wf.jobs.rollback.outputs).toEqual({
      release_id: '${{ steps.rollback.outputs.release_id }}',
      version_id: '${{ steps.rollback.outputs.version_id }}',
      digest: '${{ steps.rollback.outputs.digest }}',
    });
    // Event rollback dùng input qua env.
    expect(rollbackStep()).toMatch(/release-state "\$RUN_ID" "\$TARGET_RELEASE_ID" rollback/);
    expect(wf.jobs.rollback.env?.TARGET_RELEASE_ID).toBe('${{ inputs.target_release_id }}');
  });

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) rollback: version_id 64 hex được nhận; dòng lạ khác bị bỏ qua', () => {
    const long = 'c'.repeat(64);
    const result = rollbackRun(`ghi chú\n${rollbackOut(UUID, long)}`);
    expect(result.status).toBe(0);
    expect(result.written).toBe(`release_id=${UUID}\nversion_id=${long}\ndigest=${DIGEST}\n`);
  });

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) rollback: thiếu, trùng hay sai dạng restored_release_id, restored_version_id, restored_digest thì thất bại và KHÔNG ghi gì (digest kiểm regex trước khi dùng)', () => {
    const bad: string[] = [
      '',
      'noise\n',
      rollbackOut(UUID, 'abc123'),
      rollbackOut(UUID, VERSION.toUpperCase()),
      rollbackOut(UUID, `${VERSION}x`),
      rollbackOut(UUID, VERSION, 'sha256:xyz'),
      rollbackOut(UUID, VERSION, `sha256:${'A'.repeat(64)}`),
      rollbackOut(UUID, VERSION, `${DIGEST}x`),
      rollbackOut(UUID, VERSION, 'latest'),
      rollbackOut('khong-phai-uuid'),
      `${rollbackOut()}restored_digest=${DIGEST}\n`,
      `${rollbackOut()}restored_version_id=${'d'.repeat(40)}\n`,
      rollbackOut().replace(/restored_digest=.*\n/, ''),
      rollbackOut().replace(/restored_version_id=.*\n/, ''),
      rollbackOut().replace(/restored_release_id=.*\n/, ''),
    ];
    for (const out of bad) {
      const result = rollbackRun(out);
      expect(result.status, JSON.stringify(out)).not.toBe(0);
      expect(result.written, JSON.stringify(out)).toBe('');
    }
  });

  it('SPEC-4/R-03 rollback về bản khác bản đích thì thất bại; đích sai dạng thì KHÔNG gọi ssm-run; máy từ chối (không có bản trước, đích không là bản trước, luật một bước) thì job lỗi và không ghi gì', () => {
    const mismatch = rollbackRun(rollbackOut(OTHER_UUID));
    expect(mismatch.status).not.toBe(0);
    expect(mismatch.written).toBe('');
    for (const target of ['', 'khong-phai-uuid', UUID.toUpperCase(), `${UUID}x`]) {
      const result = rollbackRun(rollbackOut(), 0, target);
      expect(result.status, target).not.toBe(0);
      expect(result.calls, target).toEqual([]);
      expect(result.written, target).toBe('');
    }
    for (const code of [1, 2, 70, 75]) {
      const result = rollbackRun(rollbackOut(), code);
      expect(result.status, String(code)).not.toBe(0);
      expect(result.written, String(code)).toBe('');
    }
  });

  const deployEnv = {
    GITHUB_WORKSPACE: '/work',
    IMAGE_REPOSITORY: IMAGE,
    DIGEST,
    VERSION_ID: VERSION,
    LOG_GROUP: '/production/mail-alias',
    SUPPORT_CONTACT: 'ho-tro',
  };
  const deployRun = (over: Record<string, string> = {}, fake: Parameters<typeof execute>[2] = { head: VERSION }) =>
    execute(stepRun('deploy', 'deploy'), { ...deployEnv, ...over }, fake);

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) deploy: bản trước và cấu hình theo git SHA của nó: remote-deploy với image repo@digest, gói đóng từ thư mục restored (checkout đúng version_id), --migrate=no', () => {
    const result = deployRun();
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      `${SSM} --env production ${REGION} --repo-root /work/restored -- remote-deploy --image=${IMAGE}@${DIGEST} --aws-region=eu-west-1 --log-group=/production/mail-alias --support-contact=ho-tro --migrate=no`,
    ]);
    expect(result.gitCalls).toEqual(['-C restored rev-parse HEAD']);
    const job = wf.jobs.deploy;
    const restored = job.steps.find((s) => s.name === 'checkout-restored') as Step;
    expect(restored.uses).toMatch(/^actions\/checkout@/);
    expect(restored.with).toMatchObject({ ref: '${{ needs.rollback.outputs.version_id }}', path: 'restored', 'persist-credentials': false });
    expect(job.env?.VERSION_ID).toBe('${{ needs.rollback.outputs.version_id }}');
    expect(job.env?.DIGEST).toBe('${{ needs.rollback.outputs.digest }}');
    expect(needsOf(job)).toEqual(['rollback']);
    // Kho ảnh từ ECR login và biến của Environment; checkout bản trước đứng sau checkout của commit chạy workflow (ssm-run.sh).
    const run = job.steps.find((s) => s.name === 'deploy') as Step;
    expect(run.env?.IMAGE_REPOSITORY).toBe('${{ steps.ecr.outputs.registry }}/${{ vars.ECR_REPOSITORY }}');
    expect(job.steps.findIndex((s) => s.name === 'checkout-restored')).toBeGreaterThan(job.steps.findIndex(l.isHeartbeat));
    expect(job.env?.LOG_GROUP).toBe('${{ vars.LOG_GROUP }}');
    expect(job.env?.SUPPORT_CONTACT).toBe('${{ vars.SUPPORT_CONTACT }}');
    // Không cài phụ thuộc, không chạy mã của repo ngoài ssm-run.
    expect(JSON.stringify(job)).not.toMatch(/setup-node|pnpm|npm |yarn|corepack|docker build/);
  });

  it('DSN-1/RZ-79 deploy luôn --migrate=no (migrate-cli của image cũ từ chối lịch sử mới) và không bao giờ --migrate=yes', () => {
    expect(runs(wf.jobs.deploy).join('\n')).toMatch(/--migrate=no\s*$/m);
    expect(l.allRuns()).not.toMatch(/--migrate=yes|--migrate=\$/);
  });

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) deploy: digest, version_id sai dạng hoặc thư mục restored không ở đúng commit thì thất bại và KHÔNG gọi ssm-run; ssm-run lỗi thì job lỗi', () => {
    for (const digest of ['', 'sha256:xyz', `sha256:${'A'.repeat(64)}`, `${DIGEST}x`, 'latest']) {
      const result = deployRun({ DIGEST: digest });
      expect(result.status, digest).not.toBe(0);
      expect(result.calls, digest).toEqual([]);
    }
    for (const version of ['', 'abc', VERSION.toUpperCase(), `${VERSION}x`]) {
      const result = deployRun({ VERSION_ID: version }, { head: version });
      expect(result.status, version).not.toBe(0);
      expect(result.calls, version).toEqual([]);
    }
    // HEAD của restored khác version_id (ví dụ ref rỗng làm checkout lấy commit của workflow): không đóng gói cấu hình sai.
    const wrongHead = deployRun({}, { head: 'f'.repeat(40) });
    expect(wrongHead.status).not.toBe(0);
    expect(wrongHead.calls).toEqual([]);
    expect(deployRun({}, { head: VERSION, ssmExit: 1 }).status).not.toBe(0);
  });

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) live-check: chạy `live-check production <release_id đã khôi phục>` trên máy production sau deploy; mã thoát khác 0 thì job đỏ với đúng mã đó', () => {
    const job = wf.jobs['live-check'];
    expect([...needsOf(job)].sort()).toEqual(['deploy', 'rollback']);
    expect(job.env?.RELEASE_ID).toBe('${{ needs.rollback.outputs.release_id }}');
    const check = (code: number, id = UUID) => execute(stepRun('live-check', 'check'), { RELEASE_ID: id }, { ssmExit: code });
    const ok = check(0);
    expect(ok.status).toBe(0);
    expect(ok.calls).toEqual([`${SSM} --env production ${REGION} -- live-check production ${UUID}`]);
    for (const code of [1, 2, 70, 75]) {
      const result = check(code);
      expect(result.status, String(code)).toBe(code);
      expect(result.stderr, String(code)).toContain('::error::');
    }
    for (const bad of ['', 'khong-phai-uuid', `${UUID}x`]) {
      const result = check(0, bad);
      expect(result.status, bad).not.toBe(0);
      expect(result.calls, bad).toEqual([]);
    }
    // Không sự kiện nào để ghi cho kết quả (rerun_live_check chỉ áp cho bản live_check_failed) và không rollback tiếp.
    expect(runs(job).join('\n')).not.toMatch(/rerun_live_check|release-state "\$RUN_ID" "[^"]*" [a-z_]+|--live-check-ok/);
  });

  it('SPEC-4/AC-91 (nối dây; vế Then do máy TK-32 và PLAN-5/TK-49 chứng minh) trình tự: đường thành công chỉ qua rollback → deploy → live-check; chỉ rollback (một event), không rollback hai lần; job nhả khóa không chờ duyệt, các job còn lại chờ duyệt', () => {
    const events = runs({ steps: Object.values(wf.jobs).flatMap((j) => j.steps) }).flatMap((r) => r.match(/release-state "\$RUN_ID" "\$[A-Z_]+" [a-z_]+/g) ?? []);
    expect(events).toEqual(['release-state "$RUN_ID" "$TARGET_RELEASE_ID" rollback']);
    expect(new Set(Object.values(wf.jobs).map((j) => environmentOf(j)).filter(Boolean))).toEqual(new Set([ENVIRONMENT, RELEASE_ENVIRONMENT]));
    expect(Object.entries(wf.jobs).filter(([, j]) => environmentOf(j) === RELEASE_ENVIRONMENT).map(([id]) => id).sort()).toEqual(['end-on-failure', 'finish']);
  });
});

describe('workflow rerun-live-check', { timeout: 60000 }, () => {
  const l = load('rerun-live-check.yml');
  const { wf, needsOf, runs, stepRun, execute } = l;

  commonSuite(l, 'rerun_live_check', 'release_id', ['begin', 'live-check', 'finish'], ['check-input', 'begin', 'live-check', 'finish']);

  const check = (code: number, id = UUID) => execute(stepRun('live-check', 'check'), { RELEASE_ID: id }, { ssmExit: code });
  const record = (ok: string, id = UUID, ssmExit = 0, ssmExits?: number[]) =>
    execute(stepRun('live-check', 'record'), { RELEASE_ID: id, LIVE_CHECK_OK: ok }, { ssmExit, ssmExits });
  const recordLine = (ok: string) => `${SSM} --env production ${REGION} -- release-state 1234567890 ${UUID} rerun_live_check --live-check-ok=${ok}`;

  it('DSN-1/API-99 rerun chạy API-92: live-check production <release_id> trên máy production với release_id là input; mã thoát 0 ghi ok=true, mọi mã khác ok=false mà bước vẫn thoát 0', () => {
    const job = wf.jobs['live-check'];
    expect(needsOf(job)).toEqual(['begin']);
    expect(job.env?.RELEASE_ID).toBe('${{ inputs.release_id }}');
    const ok = check(0);
    expect(ok).toMatchObject({ status: 0, written: 'ok=true\n', calls: [`${SSM} --env production ${REGION} -- live-check production ${UUID}`] });
    for (const code of [1, 2, 70, 75, 137]) {
      const result = check(code);
      expect(result.status, String(code)).toBe(0);
      expect(result.written, String(code)).toBe('ok=false\n');
      expect(result.stderr, String(code)).toContain('::error::');
    }
    for (const bad of ['', 'khong-phai-uuid', UUID.toUpperCase(), `${UUID}x`]) {
      const result = check(0, bad);
      expect(result.status, bad).not.toBe(0);
      expect(result.calls, bad).toEqual([]);
      expect(result.written, bad).toBe('');
    }
  });

  it('SPEC-4/AC-109 (nối dây; trạng thái do máy trạng thái chứng minh) chạy lại kiểm live và kiểm live đạt: ghi rerun_live_check --live-check-ok=true cho release_id (bản sang live, X-12), job đạt và finish nhả khóa', () => {
    const result = record('true');
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([recordLine('true')]);
    expect(result.sleeps).toEqual([]);
    const verdict = execute(stepRun('live-check', 'verdict'), { LIVE_CHECK_OK: 'true' });
    expect(verdict.status).toBe(0);
    // Kết quả đi từ bước check sang record và verdict qua output của bước.
    const steps = wf.jobs['live-check'].steps;
    expect(steps.find((s) => s.name === 'check')?.id).toBe('check');
    expect(steps.find((s) => s.name === 'record')?.env?.LIVE_CHECK_OK).toBe('${{ steps.check.outputs.ok }}');
    expect(steps.find((s) => s.name === 'verdict')?.env?.LIVE_CHECK_OK).toBe('${{ steps.check.outputs.ok }}');
    expect(steps.map((s) => s.name).filter(Boolean)).toEqual(['heartbeat', 'check', 'record', 'verdict']);
  });

  it('SPEC-4/AC-110 (nối dây; trạng thái do máy trạng thái chứng minh) chạy lại kiểm live và kiểm live lại lỗi: ghi --live-check-ok=false (vẫn "live, kiểm lỗi", X-13), job đỏ ở bước cuối, KHÔNG rollback tự động', () => {
    const result = record('false');
    expect(result.status).toBe(0);
    expect(result.calls).toEqual([recordLine('false')]);
    expect(result.calls.join('\n')).not.toMatch(/rollback/);
    for (const ok of ['false', '', 'TRUE', 'yes']) {
      const verdict = execute(stepRun('live-check', 'verdict'), { LIVE_CHECK_OK: ok });
      expect(verdict.status, JSON.stringify(ok)).toBe(1);
      expect(verdict.calls, ok).toEqual([]);
      expect(verdict.stderr, ok).toContain('::error::');
    }
    expect(l.allRuns()).not.toMatch(/\brollback\b/);
    expect(l.allRuns()).not.toMatch(/remote-deploy/);
  });

  it('SPEC-4/AC-110 (nối dây; trạng thái do máy trạng thái chứng minh) record: guard chặn kết quả không phải đúng true hoặc false và release_id sai dạng: thất bại và KHÔNG gọi ssm-run', () => {
    for (const ok of ['', 'TRUE', 'yes', '1', 'true ', 'false;true']) {
      const result = record(ok);
      expect(result.status, JSON.stringify(ok)).not.toBe(0);
      expect(result.calls, JSON.stringify(ok)).toEqual([]);
    }
    for (const bad of ['', 'khong-phai-uuid', `${UUID}x`]) {
      const result = record('true', bad);
      expect(result.status, bad).not.toBe(0);
      expect(result.calls, bad).toEqual([]);
    }
  });

  it('DSN-1/API-99 record thử lại tối đa 3 lần (nghỉ 5 giây) với mọi mã khác 0: máy từ chối (bản không ở live_check_failed, AC-111) thì sau 3 lần job lỗi với mã của lần cuối', () => {
    const flaky = record('false', UUID, 0, [70, 1, 0]);
    expect(flaky.status).toBe(0);
    expect(flaky.calls).toEqual([recordLine('false'), recordLine('false'), recordLine('false')]);
    expect(flaky.sleeps).toEqual(['5', '5']);
    const rejected = record('true', UUID, 1);
    expect(rejected.status).toBe(1);
    expect(rejected.calls).toHaveLength(3);
    expect(rejected.sleeps).toEqual(['5', '5']);
    expect(record('true', UUID, 0, [1, 1, 70, 0]).status).toBe(70);
  });

  it('DSN-1/API-99 rerun chỉ ghi sự kiện rerun_live_check (một lệnh ghi trong vòng thử lại), không đổi trạng thái bằng sự kiện nào khác', () => {
    const events = runs({ steps: Object.values(wf.jobs).flatMap((j) => j.steps) }).flatMap((r) => r.match(/release-state "\$RUN_ID" "\$[A-Z_]+" [a-z_]+/g) ?? []);
    expect(events).toEqual(['release-state "$RUN_ID" "$RELEASE_ID" rerun_live_check']);
  });
});
