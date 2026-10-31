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
  createSesClient,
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
const REGION = 'test-region-1';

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
      reason: 'Error',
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

  it('SPEC-4/R-11: kênh gửi không bao giờ trả lời thì send vẫn kết thúc sau timeoutMs, trả false, ghi đúng một dòng log và không để lại timer', async () => {
    vi.useFakeTimers();
    try {
      const transport: AlertTransport = { send: () => new Promise<void>(() => {}) };
      const { logger, lines } = captureLogger();
      const sender = new AlertSender(configWith(OPS), FROM, transport, logger, 50);

      let settled: boolean | undefined;
      const pending = sender.send({ subject: 's', text: 't' }).then((value) => (settled = value));

      await vi.advanceTimersByTimeAsync(49);
      expect(settled).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;

      expect(settled).toBe(false);
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toMatchObject({ level: 50, msg: 'Không gửi được cảnh báo qua kênh SES' });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('SPEC-4/R-11: không truyền timeoutMs thì mặc định 10000 ms', async () => {
    vi.useFakeTimers();
    try {
      const transport: AlertTransport = { send: () => new Promise<void>(() => {}) };
      const { logger } = captureLogger();
      const sender = new AlertSender(configWith(OPS), FROM, transport, logger);

      let settled: boolean | undefined;
      const pending = sender.send({ subject: 's', text: 't' }).then((value) => (settled = value));

      await vi.advanceTimersByTimeAsync(9999);
      expect(settled).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(settled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('SPEC-4/R-11: gửi thành công hoặc lỗi trước hạn thì timer được dọn', async () => {
    vi.useFakeTimers();
    try {
      const { logger } = captureLogger();
      await new AlertSender(configWith(OPS), FROM, new FakeTransport(), logger, 50).send({ subject: 's', text: 't' });
      expect(vi.getTimerCount()).toBe(0);

      const failing: AlertTransport = { send: () => Promise.reject(new Error('x')) };
      await new AlertSender(configWith(OPS), FROM, failing, logger, 50).send({ subject: 's', text: 't' });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('SPEC-4/R-11: kênh gửi từ chối muộn sau khi đã quá hạn không tạo unhandled rejection và không ghi thêm log', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let rejectLate: (reason: unknown) => void = () => {};
      const transport: AlertTransport = {
        send: () => new Promise<void>((_resolve, reject) => (rejectLate = reject)),
      };
      const { logger, lines } = captureLogger();
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown) => unhandled.push(reason);
      process.on('unhandledRejection', onUnhandled);
      try {
        const pending = new AlertSender(configWith(OPS), FROM, transport, logger, 50).send({ subject: 's', text: 't' });
        await vi.advanceTimersByTimeAsync(50);
        await pending;
        rejectLate(new Error('muộn'));
        await vi.advanceTimersByTimeAsync(0);
        await new Promise((resolve) => setImmediate(resolve));
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }

      expect(unhandled).toEqual([]);
      expect(lines).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['ThrottlingException', 'ThrottlingException'],
    ['MessageRejected', 'MessageRejected'],
  ])('SPEC-4/R-11: log lỗi có reason lấy từ name của lỗi (%s) để phân biệt nguyên nhân', async (name, expected) => {
    const failure = Object.assign(new Error('mô tả có ops@example.test'), { name });
    const transport: AlertTransport = { send: () => Promise.reject(failure) };
    const { logger, lines } = captureLogger();

    await new AlertSender(configWith(OPS), FROM, transport, logger).send({ subject: 's', text: 't' });

    expect(JSON.parse(lines[0]!)).toMatchObject({ reason: expected });
  });

  it('SPEC-4/R-11: lỗi Error thường (Region is missing) có reason Error; hết hạn có reason riêng', async () => {
    const { logger, lines } = captureLogger();
    const missing: AlertTransport = { send: () => Promise.reject(new Error('Region is missing')) };
    await new AlertSender(configWith(OPS), FROM, missing, logger).send({ subject: 's', text: 't' });
    expect(JSON.parse(lines[0]!)).toMatchObject({ reason: 'Error' });
    expect(lines[0]).not.toContain('Region is missing');

    vi.useFakeTimers();
    try {
      const hang: AlertTransport = { send: () => new Promise<void>(() => {}) };
      const pending = new AlertSender(configWith(OPS), FROM, hang, logger, 5).send({ subject: 's', text: 't' });
      await vi.advanceTimersByTimeAsync(5);
      await pending;
      expect(JSON.parse(lines[1]!)).toMatchObject({ reason: 'AlertSendTimeout' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('SPEC-4/R-11: name của lỗi không khớp mẫu định danh thì bỏ reason (không rò rỉ nội dung tuỳ ý)', async () => {
    const hostile = Object.assign(new Error('x'), { name: 'ops@example.test\nSecret token=abc' });
    const transport: AlertTransport = { send: () => Promise.reject(hostile) };
    const { logger, lines, output } = captureLogger();

    await new AlertSender(configWith(OPS), FROM, transport, logger).send({ subject: 'Tiêu đề bí mật', text: 'Nội dung bí mật' });

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).not.toHaveProperty('reason');
    for (const secret of [OPS, 'Secret', 'abc', 'Tiêu đề bí mật', 'Nội dung bí mật']) {
      expect(output()).not.toContain(secret);
    }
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

  it('SPEC-4/R-17: tiêu đề chứa CR/LF hoặc ký tự điều khiển được gộp thành một khoảng trắng trước khi gửi (chống chèn header)', async () => {
    const send = vi.fn().mockResolvedValue({});
    const transport = new SesAlertTransport({ send } as unknown as SESv2Client);

    await transport.send({
      from: FROM,
      to: OPS,
      subject: 'Hub H1\r\nBcc: kẻ-xấu@example.test\u0000\u0007\t\u007f lỗi',
      text: 'Dòng 1\nDòng 2',
    });

    const command = send.mock.calls[0]![0] as SendEmailCommand;
    expect(command.input.Content?.Simple?.Subject?.Data).toBe('Hub H1 Bcc: kẻ-xấu@example.test lỗi');
    expect(command.input.Content?.Simple?.Body?.Text?.Data).toBe('Dòng 1\nDòng 2');
  });

  it('DSN-1/DEC-13: lỗi của client SES được chuyển nguyên cho AlertSender xử lý (reject)', async () => {
    const failure = new Error('throttled');
    const transport = new SesAlertTransport({ send: () => Promise.reject(failure) } as unknown as SESv2Client);

    await expect(transport.send({ from: FROM, to: OPS, subject: 's', text: 't' })).rejects.toBe(failure);
  });
});

describe('DSN-1/DEC-13 createSesClient', () => {
  it('SPEC-4/R-11: client được dựng với đúng region truyền vào (không phụ thuộc AWS_REGION) và có timeout kết nối, timeout yêu cầu', async () => {
    vi.stubEnv('AWS_REGION', '');
    try {
      const client = createSesClient('test-region-1');

      await expect(client.config.region()).resolves.toBe('test-region-1');
      const handler = client.config.requestHandler as unknown as {
        configProvider: Promise<{ connectionTimeout?: number; requestTimeout?: number }>;
      };
      const options = await handler.configProvider;
      expect(options.connectionTimeout).toBeGreaterThan(0);
      expect(options.requestTimeout).toBeGreaterThan(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('DSN-1/CMP-10 AlertsModule', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alerts-test-'));
    const file = join(dir, 'staging.yaml');
    writeFileSync(
      file,
      `ops:\n  mailbox: ${OPS}\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n`,
    );
    vi.stubEnv('CONFIG_FILE', file);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('DSN-1/DEC-13: register({ fromAddress, region }) dựng AlertSender dùng kênh SES', async () => {
    @Module({ imports: [ConfigModule, AlertsModule.register({ fromAddress: FROM, region: REGION })] })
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
    expect(() => AlertsModule.register({ fromAddress: '', region: REGION })).toThrow('fromAddress');
    expect(() => AlertsModule.register({ fromAddress: 'khong-phai-dia-chi', region: REGION })).toThrow('fromAddress');
  });

  it('DSN-1/DEC-13: thiếu region hoặc region rỗng thì register ném lỗi lúc dựng module (không có mặc định)', () => {
    expect(() => AlertsModule.register({ fromAddress: FROM } as never)).toThrow('region');
    expect(() => AlertsModule.register({ fromAddress: FROM, region: '' })).toThrow('region');
    expect(() => AlertsModule.register({ fromAddress: FROM, region: '   ' })).toThrow('region');
  });
});
