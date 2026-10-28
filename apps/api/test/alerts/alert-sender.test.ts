import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { SendEmailCommand, type SESv2Client } from '@aws-sdk/client-sesv2';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALERT_TRANSPORT,
  AlertSender,
  SesAlertTransport,
  type AlertMessage,
  type AlertTransport,
} from '../../src/alerts/alert-sender';
import { AlertsModule } from '../../src/alerts/alerts.module';
import { ConfigModule } from '../../src/common/config/config.module';
import type { AppConfig } from '../../src/common/config/config.schema';
import { createLogger } from '../../src/common/logging/logger';

// Địa chỉ dưới đây chỉ là giá trị thử trong test; địa chỉ gửi thật do owner chốt (PLAN-1, điểm còn mở).
const OPS = 'ops@example.test';
const FROM = 'from-sender@example.test';

const configWith = (mailbox: string) => ({ ops: { mailbox } }) as AppConfig;

class FakeTransport implements AlertTransport {
  readonly sent: AlertMessage[] = [];
  async send(message: AlertMessage): Promise<void> {
    this.sent.push(message);
  }
}

function captureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  return { logger: createLogger({ stream }), output: () => lines.join(''), lines };
}

describe('DSN-1/CMP-10 AlertSender gửi cảnh báo tới ops.mailbox qua kênh DEC-13', () => {
  it('DSN-1/CMP-10: gửi đúng một thư tới ops.mailbox của cấu hình, từ địa chỉ gửi được cấp, với tiêu đề và nội dung đã cho', async () => {
    const transport = new FakeTransport();
    const { logger } = captureLogger();
    const sender = new AlertSender(configWith(OPS), FROM, transport, logger);

    const delivered = await sender.send({ subject: 'Hub H1 không truy cập được', text: 'Bước kiểm: gmail' });

    expect(delivered).toBe(true);
    expect(transport.sent).toEqual([
      { from: FROM, to: OPS, subject: 'Hub H1 không truy cập được', text: 'Bước kiểm: gmail' },
    ]);
  });

  it('SPEC-4/T-07: địa chỉ nhận lấy từ cấu hình, đổi cấu hình thì đổi người nhận', async () => {
    const transport = new FakeTransport();
    const { logger } = captureLogger();
    await new AlertSender(configWith('other-ops@example.test'), FROM, transport, logger).send({
      subject: 's',
      text: 't',
    });

    expect(transport.sent.map((message) => message.to)).toEqual(['other-ops@example.test']);
  });

  it('SPEC-4/R-11: kênh gửi trả lỗi (reject) thì send không ném, trả false và chỉ ghi một dòng log lỗi không chứa địa chỉ hay thông điệp lỗi', async () => {
    const failure = Object.assign(new Error('credential=AKIA-SECRET-VALUE tới ops@example.test'), {
      code: 'MessageRejected',
    });
    const transport: AlertTransport = { send: () => Promise.reject(failure) };
    const { logger, output, lines } = captureLogger();
    const sender = new AlertSender(configWith(OPS), FROM, transport, logger);

    await expect(sender.send({ subject: 'Tiêu đề bí mật', text: 'Nội dung bí mật' })).resolves.toBe(false);

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(entry).toMatchObject({
      level: 50,
      msg: 'Không gửi được cảnh báo qua kênh SES',
      err: { type: 'Error', code: 'MessageRejected' },
    });
    for (const secret of [OPS, FROM, 'AKIA-SECRET-VALUE', 'Tiêu đề bí mật', 'Nội dung bí mật']) {
      expect(output()).not.toContain(secret);
    }
  });

  it('SPEC-4/R-11: kênh gửi ném lỗi đồng bộ cũng không làm send ném, trả false và ghi log', async () => {
    const transport: AlertTransport = {
      send: () => {
        throw new Error('hỏng ngay lập tức');
      },
    };
    const { logger, lines } = captureLogger();
    const sender = new AlertSender(configWith(OPS), FROM, transport, logger);

    await expect(sender.send({ subject: 's', text: 't' })).resolves.toBe(false);

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: 50, err: { type: 'Error' } });
  });

  it('SPEC-4/R-11: gửi thành công không ghi dòng log lỗi nào', async () => {
    const { logger, lines } = captureLogger();
    await new AlertSender(configWith(OPS), FROM, new FakeTransport(), logger).send({ subject: 's', text: 't' });

    expect(lines).toEqual([]);
  });
});

describe('DSN-1/DEC-13 SesAlertTransport chuyển thư sang Amazon SES', () => {
  it('DSN-1/DEC-13: gọi SendEmail của SES v2 với From, To, tiêu đề và nội dung văn bản UTF-8', async () => {
    const send = vi.fn().mockResolvedValue({ MessageId: 'fake-id' });
    const transport = new SesAlertTransport({ send } as unknown as SESv2Client);

    await transport.send({ from: FROM, to: OPS, subject: 'Tiêu đề', text: 'Nội dung' });

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]![0] as SendEmailCommand;
    expect(command).toBeInstanceOf(SendEmailCommand);
    expect(command.input).toEqual({
      FromEmailAddress: FROM,
      Destination: { ToAddresses: [OPS] },
      Content: {
        Simple: {
          Subject: { Data: 'Tiêu đề', Charset: 'UTF-8' },
          Body: { Text: { Data: 'Nội dung', Charset: 'UTF-8' } },
        },
      },
    });
  });

  it('DSN-1/DEC-13: lỗi của client SES được chuyển nguyên cho AlertSender xử lý (reject)', async () => {
    const failure = new Error('throttled');
    const transport = new SesAlertTransport({ send: () => Promise.reject(failure) } as unknown as SESv2Client);

    await expect(transport.send({ from: FROM, to: OPS, subject: 's', text: 't' })).rejects.toBe(failure);
  });
});

describe('DSN-1/CMP-10 AlertsModule', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alerts-test-'));
    const file = join(dir, 'staging.yaml');
    writeFileSync(
      file,
      `ops:\n  mailbox: ${OPS}\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\n`,
    );
    vi.stubEnv('CONFIG_FILE', file);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('DSN-1/DEC-13: register({ fromAddress }) dựng AlertSender dùng kênh SES', async () => {
    @Module({ imports: [ConfigModule, AlertsModule.register({ fromAddress: FROM })] })
    class ProbeModule {}

    const context = await NestFactory.createApplicationContext(ProbeModule, { logger: false });
    try {
      expect(context.get(AlertSender)).toBeInstanceOf(AlertSender);
      expect(context.get(ALERT_TRANSPORT)).toBeInstanceOf(SesAlertTransport);
    } finally {
      await context.close();
    }
  });

  it('DSN-1/CMP-10: địa chỉ gửi không phải địa chỉ email hợp lệ thì register ném lỗi lúc dựng module (không đoán địa chỉ)', () => {
    expect(() => AlertsModule.register({ fromAddress: '' })).toThrow('fromAddress');
    expect(() => AlertsModule.register({ fromAddress: 'khong-phai-dia-chi' })).toThrow('fromAddress');
  });
});
