import 'reflect-metadata';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { AlertSender, type AlertMessage, type AlertTransport } from '../../src/alerts/alert-sender';
import type { AppConfig } from '../../src/common/config/config.schema';
import { createLogger } from '../../src/common/logging/logger';
import { createAlertTestCommand } from '../../src/ops-cli/alert-test.command';
import { runOpsCli, type CliIo } from '../../src/ops-cli/main';

// Địa chỉ dưới đây chỉ là giá trị thử; test không gọi SES thật.
const OPS = 'ops@example.test';
const FROM = 'from-sender@example.test';
const config = { ops: { mailbox: OPS } } as AppConfig;

class FakeTransport implements AlertTransport {
  readonly sent: AlertMessage[] = [];
  constructor(private readonly failure?: Error) {}
  async send(message: AlertMessage): Promise<void> {
    if (this.failure) throw this.failure;
    this.sent.push(message);
  }
}

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      logLines.push(String(chunk));
      done();
    },
  });
  const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
  return { io, out, err, logger: createLogger({ stream }), log: () => logLines.join('') };
}

function setup(transport: AlertTransport) {
  const cap = capture();
  const sender = new AlertSender(config, FROM, transport, cap.logger);
  const commands = [createAlertTestCommand({ createSender: () => sender })];
  return { ...cap, run: (argv: string[]) => runOpsCli(argv, commands, cap.io) };
}

describe('ops-cli alert-test', () => {
  it('SPEC-4/AC-37: Operator chạy alert-test thì hộp thư vận hành nhận đúng một cảnh báo thử và lệnh thoát 0', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    const code = await t.run(['alert-test']);

    expect(code).toBe(0);
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toMatchObject({ from: FROM, to: OPS });
    expect(transport.sent[0]!.subject).toContain('thử');
    expect(t.err).toEqual([]);
    expect(t.out.join('\n')).not.toContain(OPS);
  });

  it('SPEC-4/AC-37: kênh SES lỗi thì lệnh thoát 1, ghi log, và thông báo không lộ chi tiết SES hay địa chỉ', async () => {
    const failure = Object.assign(new Error(`SES từ chối ${OPS} arn:aws:ses:xx secret-detail`), { name: 'MessageRejected' });
    const t = setup(new FakeTransport(failure));

    const code = await t.run(['alert-test']);

    expect(code).toBe(1);
    expect(t.err.join('\n')).toContain('alert-test');
    const shown = t.err.join('\n') + t.out.join('\n');
    expect(shown).not.toContain('secret-detail');
    expect(shown).not.toContain('arn:aws');
    expect(shown).not.toContain(OPS);
    expect(shown).not.toContain('MessageRejected');
    expect(t.log()).toContain('Không gửi được cảnh báo qua kênh SES');
  });

  it('SPEC-4/AC-37: không dựng được bộ gửi (thiếu cấu hình) thì thoát 1 và không lộ chi tiết lỗi', async () => {
    const cap = capture();
    const command = createAlertTestCommand({
      createSender: () => {
        throw new Error('chi-tiet-noi-bo postgres://u:p@h/db');
      },
    });

    const code = await runOpsCli(['alert-test'], [command], cap.io);

    expect(code).toBe(1);
    expect(cap.err.join('\n')).not.toContain('chi-tiet-noi-bo');
    expect(cap.err.join('\n')).not.toContain('postgres://');
  });

  it('SPEC-4/AC-37: lệnh không biết hoặc thiếu lệnh thì thoát khác 0, in usage liệt kê alert-test và không gửi gì', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    for (const argv of [['khong-biet'], []]) {
      const code = await t.run(argv);
      expect(code).not.toBe(0);
    }
    expect(t.err.join('\n')).toContain('Usage');
    expect(t.err.join('\n')).toContain('alert-test');
    expect(transport.sent).toEqual([]);
  });

  it('SPEC-4/AC-37: alert-test nhận tham số thừa thì thoát khác 0 với usage và không gửi gì', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    const code = await t.run(['alert-test', '--them']);

    expect(code).not.toBe(0);
    expect(t.err.join('\n')).toContain('Usage');
    expect(transport.sent).toEqual([]);
  });
});
