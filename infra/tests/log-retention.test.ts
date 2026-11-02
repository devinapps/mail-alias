import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// PLAN-5/TK-25, SPEC-4/R-17, N-09, DSN-1/DM-43, DEC-14: nhóm log CloudWatch theo môi trường, thời hạn giữ lấy từ khóa logging.retention_days.
const INFRA = resolve(__dirname, '..');
const RENDER = join(INFRA, 'monitoring/render-log-group.mjs');
const COMPOSE_FILE = join(INFRA, 'compose/docker-compose.yml');
const scratch = mkdtempSync(join(tmpdir(), 'log-retention-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

// Tệp cấu hình giả của một môi trường (tệp thật nằm ở infra/config/<env>.yaml, do owner điền; PLAN-1/TK-46).
const configFile = (env: string, retention?: number): string => {
  const file = join(scratch, `${env}.yaml`);
  writeFileSync(file, retention === undefined ? 'company:\n  timezone: Asia/Ho_Chi_Minh\n' : `logging:\n  retention_days: ${retention}\n`);
  return file;
};
const render = (env: string, retention?: number) => {
  const run = spawnSync('node', [RENDER, '--env', env, '--config', configFile(env, retention)], { encoding: 'utf8' });
  expect(run.status, run.stderr).toBe(0);
  return JSON.parse(run.stdout) as { logGroupName: string; retentionInDays: number };
};

describe('giữ log 90 ngày cấu hình được', () => {
  it('SPEC-4/AC-83 nhóm log của hai môi trường có thời hạn 90 ngày, mỗi môi trường một nhóm', () => {
    const [staging, production] = [render('staging', 90), render('production', 90)];
    expect(staging.retentionInDays).toBe(90);
    expect(production.retentionInDays).toBe(90);
    expect(new Set([staging.logGroupName, production.logGroupName]).size).toBe(2);
    // Tên khớp mẫu chính sách IAM (infra/tests/iam-policies.test.ts) và luật --log-group của remote-deploy.sh: nằm dưới /<env>/.
    expect(staging.logGroupName).toBe('/staging/mail-alias');
    expect(production.logGroupName).toBe('/production/mail-alias');
  });

  it('SPEC-4/AC-83 không đặt khóa thì 90 (mặc định của schema); đổi khóa sang giá trị khác thì tệp sinh ra đổi theo, không đổi mã', () => {
    expect(render('staging').retentionInDays).toBe(90);
    expect(render('staging', 30).retentionInDays).toBe(30);
    expect(render('staging', 365)).toEqual({ ...render('staging', 90), retentionInDays: 365 });
  });

  it('SPEC-4/AC-83 giá trị không phải số nguyên dương thì script từ chối, không sinh tệp', () => {
    for (const bad of [0, -1, 1.5]) {
      const run = spawnSync('node', [RENDER, '--env', 'staging', '--config', configFile('bad', bad)], { encoding: 'utf8' });
      expect(run.status, String(bad)).not.toBe(0);
      expect(run.stdout).toBe('');
      expect(run.stderr).toContain('logging.retention_days');
    }
  });

  it('SPEC-4/AC-83 dòng log 10:00 ngày 01/01/2027 còn ở 09:59:59 ngày 01/04/2027 và hết hạn đúng lúc 10:00:00', async () => {
    const { isLogRetained } = (await import(RENDER)) as { isLogRetained: (createdAt: Date, now: Date, retentionDays: number) => boolean };
    const created = new Date('2027-01-01T10:00:00+07:00');
    expect(isLogRetained(created, new Date('2027-04-01T09:59:59+07:00'), 90)).toBe(true);
    expect(isLogRetained(created, new Date('2027-04-01T10:00:00+07:00'), 90)).toBe(false);
  });

  it('SPEC-4/AC-83 Compose đẩy log của api, worker và caddy qua awslogs vào nhóm của môi trường, không tự tạo nhóm (web-static chạy một lần rồi thoát, như DM-43 của compose.test)', () => {
    const compose = parse(readFileSync(COMPOSE_FILE, 'utf8')) as { services: Record<string, { logging?: { driver: string; options: Record<string, string> } }> };
    for (const name of ['api', 'worker', 'caddy']) {
      const service = compose.services[name]!;
      expect(service.logging?.driver, name).toBe('awslogs');
      expect(service.logging?.options['awslogs-group'], name).toContain('AWSLOGS_GROUP');
      expect(service.logging?.options['awslogs-create-group'], name).toBe('false');
    }
  });
});
