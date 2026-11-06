import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, Global, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import type { SsmClient } from '../../src/common/config/secrets';
import { SSM_CLIENT } from '../../src/mail/mail.module';
import { AnnouncementsSendingModule } from '../../src/accounts/announcements/announcements.controller';
import { createAppModule } from '../../src/app.module';
import { WorkspacePreparerModule } from '../../src/provisioning/deferred-workspace-preparer';
import { ProvisioningModule } from '../../src/provisioning/provisioning.module';
import { WORKSPACE_PREPARER } from '../../src/provisioning/workspace-preparer.port';
import { DirectoryClient } from '../../src/google/directory.client';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { getSession } from '../../src/common/guards/session.guard';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from './postgres';
import { BASE_CONFIG as CONFIG, BASE_CONFIG_VALUES } from './base-config';
import { STAGED_FILE_CLEANER } from '../../src/accounts/account-delete.service';


// PLAN-4/TK-61: client SSM giả cho test dựng AppModule (không có AWS): tham số mail.signing_key_param của BASE_CONFIG trả một khóa cố định.
export const TEST_MAIL_SIGNING_KEY = 'khoa-ky-co-dinh-cua-test';
export const testSsm = (values: Record<string, string> = { [BASE_CONFIG_VALUES.mailSigningKeyParam]: TEST_MAIL_SIGNING_KEY }): SsmClient => ({
  getParameter: async ({ Name }) => ({ Parameter: values[Name] === undefined ? {} : { Value: values[Name] } }),
});

// Module toàn cục cấp SSM_CLIENT; import cạnh AppModule.
@Global()
@Module({ providers: [{ provide: SSM_CLIENT, useValue: testSsm() }], exports: [SSM_CLIENT] })
export class FakeSsmModule {}

@Controller('probe')
class WhoAmIController {
  @Get('whoami')
  whoami(@Req() request: object) {
    return getSession(request);
  }
}
@Module({ controllers: [WhoAmIController] })
class ProbeModule {}

export interface Harness {
  pool: Pool;
  app: NestExpressApplication;
  baseUrl: string;
  close(): Promise<void>;
}

// AppModule thật + Postgres thật (migration 0001 tới 0004 và 0009) + route thử cần phiên (/probe/whoami), dựng như main.ts.
// PLAN-3/TK-53: khi test tự cấp Google giả (extras xuất DirectoryClient) thì module Google thật bị thay bằng module rỗng, một cách xác định; không để hai module
// global cùng cấp một token rồi trông vào thứ tự resolve của Nest. Test cần đường Google thật (GOOGLE_RUNTIME_OVERRIDES) không xuất DirectoryClient nên giữ bản thật.
class NoGoogleModule {}
const exportsToken = (token: unknown) => (module: unknown): boolean => ((Reflect.getMetadata('exports', module as object) ?? []) as unknown[]).includes(token);
const providesDirectoryClient = exportsToken(DirectoryClient);
const providesGmailClient = exportsToken(GmailMailClient);
const providesGoogleAuth = exportsToken(GoogleAuthService);

// PLAN-3/TK-54: WORKSPACE_PREPARER production (WorkspacePreparerModule, toàn cục) bị bỏ khỏi ProvisioningModule khi test tự cấp preparer (extras xuất token này) hay
// khi `withoutPreparer` (dựng điều kiện 501 xác định), để không có hai module global cùng cấp một token. Metadata được trả lại ngay sau khi Nest quét xong.
const providesPreparer = exportsToken(WORKSPACE_PREPARER);

export async function startHarness(extraModules: unknown[] = [], options: { withoutPreparer?: boolean; tempDir?: string } = {}): Promise<Harness> {
  // Test tự đăng ký AnnouncementsSendingModule (người gửi giả) thì không nhân đôi controller của AppModule.
  const ownsAnnouncements = extraModules.some((module) => (module as { module?: unknown }).module === AnnouncementsSendingModule);
  const replaceGoogle = extraModules.some(providesDirectoryClient);
  // Thông báo (cần GmailMailClient và GoogleAuthService) và chỉ mục mail (cần GmailMailClient) chỉ ở lại khi Google đã thay mà test vẫn cấp đủ client của chúng.
  const hasGmail = !replaceGoogle || extraModules.some(providesGmailClient);
  const hasAuth = !replaceGoogle || extraModules.some(providesGoogleAuth);
  const appModule = createAppModule(replaceGoogle ? NoGoogleModule : undefined, { announcements: !ownsAnnouncements && hasGmail && hasAuth, mailIndex: hasGmail && hasAuth, stagedFileCleaner: !extraModules.some(exportsToken(STAGED_FILE_CLEANER)) });
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  const database: TestDatabase = await createTestDatabase();
  const pool = new Pool({ connectionString: database.connectionUri });
  for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
    await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'harness-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^(000[1-5]|0009|0043)_/.test(name))) writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
  await runMigrations(pool, { dir });
  // PLAN-4/TK-61: test cần thư mục tạm riêng đặt mail.temp_dir; ứng dụng đọc nó từ cấu hình như môi trường thật.
  writeFileSync(join(dir, 'config.yaml'), options.tempDir === undefined ? CONFIG : CONFIG.replace(`temp_dir: ${BASE_CONFIG_VALUES.mailTempDir}`, `temp_dir: ${options.tempDir}`));
  process.env.CONFIG_FILE = join(dir, 'config.yaml');
  process.env.DATABASE_URL = database.connectionUri;
  @Module({ imports: [appModule, FakeSsmModule, ProbeModule, ...(extraModules as never[])] })
  class RootModule {}
  const provisioningImports = (Reflect.getMetadata('imports', ProvisioningModule) ?? []) as unknown[];
  if (options.withoutPreparer === true || extraModules.some(providesPreparer)) {
    Reflect.defineMetadata('imports', provisioningImports.filter((module) => module !== WorkspacePreparerModule), ProvisioningModule);
  }
  let app: NestExpressApplication;
  try {
    app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false, bodyParser: false });
  } finally {
    Reflect.defineMetadata('imports', provisioningImports, ProvisioningModule);
  }
  configureHttp(app, { bodyLimitBytes: 1_048_576, logger: createLogger() });
  await app.listen(0, '127.0.0.1');
  return {
    pool,
    app,
    baseUrl: await app.getUrl(),
    close: async () => {
      await app.close();
      await pool.end();
      await database.drop();
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
