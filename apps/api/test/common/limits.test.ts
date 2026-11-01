import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/common/config/config.module';
import { HttpExceptionFilter } from '../../src/common/errors/http-exception.filter';
import { createLogger } from '../../src/common/logging/logger';
import { GuardsModule } from '../../src/common/guards/guards.module';
import { SESSION_READER, type SessionReader } from '../../src/common/guards/session.guard';
import { assertWithinLimit } from '../../src/common/limits/assert-within-limit';
import { LimitsController } from '../../src/common/limits/limits.controller';

const open: NestExpressApplication[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

async function start(limits: Record<string, number>, signedIn: boolean): Promise<string> {
  const reader: SessionReader = { read: async () => (signedIn ? { accountId: 'a-1', role: 'alias' } : null) };
  @Module({
    controllers: [LimitsController],
    providers: [{ provide: CONFIG, useValue: { limits } }],
    imports: [GuardsModule.register({ providers: [{ provide: SESSION_READER, useValue: reader }] })],
  })
  class TestModule {}
  const app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
  app.useGlobalFilters(new HttpExceptionFilter(createLogger()));
  await app.listen(0, '127.0.0.1');
  open.push(app);
  return await app.getUrl();
}

const LIMITS = {
  attachment_per_mail_bytes: 20_971_520,
  drive_upload_bytes: 268_435_456,
  unsent_upload_per_alias_bytes: 52_428_800,
  drive_quota_per_alias_bytes: 10_737_418_240,
};

describe('DSN-1/API-91 GET /api/config/limits', () => {
  it('SPEC-4/AC-25: trả giới hạn đính kèm 20 MB đọc từ cấu hình, không từ hằng trong mã', async () => {
    const base = await start(LIMITS, true);
    const response = await fetch(`${base}/api/config/limits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      attachmentPerMailBytes: 20_971_520,
      driveUploadBytes: 268_435_456,
      unsentUploadPerAliasBytes: 52_428_800,
      driveQuotaPerAliasBytes: 10_737_418_240,
    });
  });

  it('SPEC-4/AC-25: không có phiên thì 401', async () => {
    const base = await start(LIMITS, false);
    expect((await fetch(`${base}/api/config/limits`)).status).toBe(401);
  });
});

describe('assertWithinLimit', () => {
  it('SPEC-4/AC-24: tệp 268 435 457 byte vượt giới hạn Drive 268 435 456 bị từ chối 413', () => {
    expect(() => assertWithinLimit(268_435_457, 268_435_456)).toThrowError(expect.objectContaining({ code: 'PAYLOAD_TOO_LARGE', status: 413 }) as Error);
  });

  it('SPEC-4/AC-25: 20 971 521 byte bị từ chối, 20 971 520 byte được nhận', () => {
    expect(() => assertWithinLimit(20_971_521, 20_971_520)).toThrow();
    expect(() => assertWithinLimit(20_971_520, 20_971_520)).not.toThrow();
  });
});
