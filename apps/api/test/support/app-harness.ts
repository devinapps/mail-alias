import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { getSession } from '../../src/common/guards/session.guard';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from './postgres';

const CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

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
export async function startHarness(extraModules: unknown[] = []): Promise<Harness> {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  const database: TestDatabase = await createTestDatabase();
  const pool = new Pool({ connectionString: database.connectionUri });
  for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
    await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'harness-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^(000[1-5]|0009)_/.test(name))) writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
  await runMigrations(pool, { dir });
  writeFileSync(join(dir, 'config.yaml'), CONFIG);
  process.env.CONFIG_FILE = join(dir, 'config.yaml');
  process.env.DATABASE_URL = database.connectionUri;
  @Module({ imports: [AppModule, ProbeModule, ...(extraModules as never[])] })
  class RootModule {}
  const app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false, bodyParser: false });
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
