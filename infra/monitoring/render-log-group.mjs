#!/usr/bin/env node
// SPEC-4/R-17, N-09, DSN-1/DM-43, DEC-14: sinh định nghĩa nhóm log CloudWatch của một môi trường từ khóa logging.retention_days của tệp cấu hình.
// Dùng: node render-log-group.mjs --env <staging|production> --config <infra/config/<env>.yaml> [--out <tệp json>]
// Không đặt khóa thì 90, cùng mặc định với schema của api (apps/api/src/common/config/config.schema.ts). Compose nhận tên nhóm qua AWSLOGS_GROUP.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';

export const DEFAULT_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;

export function renderLogGroup(env, config) {
  const retention = config?.logging?.retention_days ?? DEFAULT_RETENTION_DAYS;
  if (!Number.isInteger(retention) || retention <= 0) throw new Error(`logging.retention_days phải là số nguyên dương, nhận ${JSON.stringify(retention)}`);
  // Nằm dưới /<env>/ như luật --log-group của infra/scripts/remote-deploy.sh và mẫu chính sách IAM (infra/tests/iam-policies.test.ts).
  return { logGroupName: `/${env}/mail-alias`, retentionInDays: retention };
}

// Dòng log tạo lúc `createdAt` còn được giữ khi `now` chưa tới createdAt + retentionDays ngày (hết hạn đúng lúc đó).
export const isLogRetained = (createdAt, now, retentionDays) => now.getTime() < createdAt.getTime() + retentionDays * DAY_MS;

function main(argv) {
  const arg = (name) => {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
  };
  const [env, configPath, out] = [arg('--env'), arg('--config'), arg('--out')];
  if (!env || !configPath) throw new Error('Thiếu --env hoặc --config');
  const json = `${JSON.stringify(renderLogGroup(env, parse(readFileSync(configPath, 'utf8'))), null, 2)}\n`;
  if (out) writeFileSync(out, json);
  else process.stdout.write(json);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
