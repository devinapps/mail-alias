import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { SendEmailCommand, type SESv2Client } from '@aws-sdk/client-sesv2';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AlertSender, type AlertMessage, type AlertTransport } from '../../src/alerts/alert-sender';
import type { AppConfig } from '../../src/common/config/config.schema';
import { createLogger } from '../../src/common/logging/logger';
import {
  AlertTestSetupError,
  buildSesAlertSender,
  createAlertTestCommand,
} from '../../src/ops-cli/alert-test.command';
import { createCliLogger, defaultCommands, runOpsCli, type CliIo } from '../../src/ops-cli/main';

// Địa chỉ dưới đây chỉ là giá trị thử; test không gọi SES thật.
const OPS = 'ops@example.test';
const FROM = 'from-sender@example.test';
const REGION = 'test-region-1';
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
  return {
    io,
    out,
    err,
    logger: createLogger({ stream }),
    log: () => logLines.join(''),
    logged: () => logLines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

function setup(transport: AlertTransport) {
  const cap = capture();
  const sender = new AlertSender(config, FROM, transport, cap.logger);
  const commands = [createAlertTestCommand({ createSender: () => sender, logger: cap.logger })];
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

  it('SPEC-4/AC-37: kênh SES lỗi thì lệnh thoát 1, ghi log, và cả màn hình lẫn log không lộ chi tiết SES hay địa chỉ', async () => {
    const failure = Object.assign(new Error(`SES từ chối ${OPS} arn:aws:ses:xx secret-detail`), { name: 'MessageRejected' });
    const t = setup(new FakeTransport(failure));

    const code = await t.run(['alert-test']);

    expect(code).toBe(1);
    expect(t.err.join('\n')).toContain('alert-test');
    const shown = t.err.join('\n') + t.out.join('\n');
    for (const secret of [OPS, 'secret-detail', 'arn:aws', 'MessageRejected']) expect(shown).not.toContain(secret);
    expect(t.log()).toContain('Không gửi được cảnh báo qua kênh SES');
    for (const secret of [OPS, 'secret-detail', 'arn:aws']) expect(t.log()).not.toContain(secret);
  });

  it('SPEC-4/AC-37: lệnh không biết hoặc thiếu lệnh thì thoát đúng 2, in usage liệt kê alert-test và không gửi gì', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    expect(await t.run(['khong-biet'])).toBe(2);
    expect(await t.run([])).toBe(2);
    expect(t.err.join('\n')).toContain('Usage');
    expect(t.err.join('\n')).toContain('alert-test');
    expect(transport.sent).toEqual([]);
  });

  it('SPEC-4/AC-37: alert-test nhận tham số thừa thì thoát đúng 2 với usage và không gửi gì', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    const code = await t.run(['alert-test', '--them']);

    expect(code).toBe(2);
    expect(t.err.join('\n')).toContain('Usage');
    expect(transport.sent).toEqual([]);
  });

  it('SPEC-4/AC-37: bộ gửi dựng lỗi không rõ nguyên nhân thì thoát 1, log mã setup_failed và không lộ chi tiết lỗi', async () => {
    const cap = capture();
    const command = createAlertTestCommand({
      createSender: () => {
        throw new Error('chi-tiet-noi-bo postgres://u:p@h/db');
      },
      logger: cap.logger,
    });

    const code = await runOpsCli(['alert-test'], [command], cap.io);

    expect(code).toBe(1);
    expect(cap.logged()[0]).toMatchObject({ reason: 'setup_failed' });
    for (const shown of [cap.err.join('\n'), cap.log()]) {
      expect(shown).not.toContain('chi-tiet-noi-bo');
      expect(shown).not.toContain('postgres://');
    }
  });
});

describe('ops-cli alert-test: buildSesAlertSender (đường chạy thật, client giả)', () => {
  const failureOf = (fn: () => unknown): AlertTestSetupError => {
    try {
      fn();
    } catch (error) {
      return error as AlertTestSetupError;
    }
    throw new Error('không ném lỗi');
  };

  it('SPEC-4/AC-37: địa chỉ gửi sai thì ném sender_invalid, không dựng client và không lộ giá trị', () => {
    const createClient = vi.fn();

    const error = failureOf(() =>
      buildSesAlertSender(config, { region: REGION, fromAddress: 'gia-tri-sai' }, capture().logger, createClient),
    );

    expect(error).toBeInstanceOf(AlertTestSetupError);
    expect(error.reason).toBe('sender_invalid');
    expect(error.message).not.toContain('gia-tri-sai');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('SPEC-4/AC-37: region rỗng hoặc chỉ khoảng trắng thì ném sender_invalid, không dựng client', () => {
    const createClient = vi.fn();

    for (const region of ['', '   ']) {
      const error = failureOf(() =>
        buildSesAlertSender(config, { region, fromAddress: FROM }, capture().logger, createClient),
      );
      expect(error.reason).toBe('sender_invalid');
    }
    expect(createClient).not.toHaveBeenCalled();
  });

  it('SPEC-4/AC-37: region và địa chỉ gửi hợp lệ thì dựng client với đúng region và gửi thư từ địa chỉ đó tới ops.mailbox', async () => {
    const send = vi.fn().mockResolvedValue({});
    const createClient = vi.fn((_region: string) => ({ send }) as unknown as Pick<SESv2Client, 'send'>);

    const sender = buildSesAlertSender(config, { region: REGION, fromAddress: FROM }, capture().logger, createClient);
    const delivered = await sender.send({ subject: 'tiêu đề', text: 'nội dung' });

    expect(delivered).toBe(true);
    expect(createClient).toHaveBeenCalledWith(REGION);
    const command = send.mock.calls[0]![0] as SendEmailCommand;
    expect(command).toBeInstanceOf(SendEmailCommand);
    expect(command.input.FromEmailAddress).toBe(FROM);
    expect(command.input.Destination?.ToAddresses).toEqual([OPS]);
  });
});

describe('ops-cli alert-test: defaultCommands (đường chạy thật, không tới SES)', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ops-cli-test-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const validYaml = [
    'ops:',
    `  mailbox: ${OPS}`,
    'release:',
    '  lock_stale_after: 15m',
    'web:',
    '  origin: https://app.example.test',
    'http:',
    '  body_limit_bytes: 1048576',
    'gmail_push:',
    '  oidc_audience: https://app.example.test/internal/gmail/push',
    '  oidc_service_account: push@example.test',
    'mail:',
    '  signing_key_param: /test/secrets/mail-signing-key',
    '  temp_dir: /tmp/mail-alias',
  ].join('\n');

  function configFile(name: string, text: string): string {
    const file = join(dir, name);
    writeFileSync(file, text);
    return file;
  }

  async function runAlertTest(env: Record<string, string | undefined>, settings?: { region: string; fromAddress: string }) {
    const cap = capture();
    const code = await runOpsCli(['alert-test'], defaultCommands(env, settings, cap.logger), cap.io);
    return { ...cap, code };
  }

  it('SPEC-4/AC-37: thiếu CONFIG_FILE thì thoát 1, log config_file_missing và màn hình nêu CONFIG_FILE', async () => {
    const r = await runAlertTest({}, { region: REGION, fromAddress: FROM });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'config_file_missing' });
    expect(r.err.join('\n')).toContain('CONFIG_FILE');
  });

  it('SPEC-4/AC-37: tệp cấu hình sai thì thoát 1, log config_invalid kèm tên khóa và không lộ giá trị cấu hình', async () => {
    const file = configFile(
      'invalid.yaml',
      ['ops:', `  mailbox: ${OPS}`, 'web:', '  origin: https://gia-tri-bi-mat.example.test/duong-dan', 'http:', '  body_limit_bytes: 1'].join('\n'),
    );

    const r = await runAlertTest({ CONFIG_FILE: file }, { region: REGION, fromAddress: FROM });

    expect(r.code).toBe(1);
    const entry = r.logged()[0]!;
    expect(entry).toMatchObject({ reason: 'config_invalid' });
    expect(entry.configKeys).toEqual(expect.arrayContaining(['web.origin', 'release.lock_stale_after']));
    for (const shown of [r.err.join('\n'), r.log()]) {
      expect(shown).not.toContain('gia-tri-bi-mat');
      expect(shown).not.toContain(OPS);
    }
  });

  it('SPEC-4/AC-37: tệp cấu hình không đọc được thì thoát 1 và log config_invalid, không lộ đường dẫn', async () => {
    const r = await runAlertTest({ CONFIG_FILE: join(dir, 'khong-ton-tai-duong-dan-rieng.yaml') }, { region: REGION, fromAddress: FROM });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'config_invalid' });
    expect(r.log()).not.toContain('khong-ton-tai-duong-dan-rieng');
    expect(r.err.join('\n')).not.toContain('khong-ton-tai-duong-dan-rieng');
  });

  it('SPEC-4/AC-37: cấu hình đủ nhưng chưa có region và địa chỉ gửi thì thoát 1, log sender_settings_missing và màn hình nêu đúng chỗ thiếu', async () => {
    const r = await runAlertTest({ CONFIG_FILE: configFile('valid.yaml', validYaml) });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'sender_settings_missing' });
    expect(r.err.join('\n')).toContain('region');
    expect(r.err.join('\n')).toContain('địa chỉ gửi');
    expect(r.log()).not.toContain(OPS);
  });

  it('SPEC-4/AC-37: địa chỉ gửi sai thì thoát 1, log sender_invalid và không lộ giá trị', async () => {
    const r = await runAlertTest(
      { CONFIG_FILE: configFile('valid2.yaml', validYaml) },
      { region: REGION, fromAddress: 'gia-tri-sai-rieng' },
    );

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'sender_invalid' });
    for (const shown of [r.err.join('\n'), r.log()]) expect(shown).not.toContain('gia-tri-sai-rieng');
  });
});

describe('ops-cli: logger của CLI', () => {
  afterEach(() => vi.restoreAllMocks());

  it('SPEC-4/AC-37: logger của CLI ghi ra stderr, không ghi gì ra stdout (stdout dành cho kết quả của lệnh)', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    createCliLogger().error({ reason: 'thu-nghiem' }, 'dòng log thử');

    const written = stderr.mock.calls.map((call) => String(call[0])).join('');
    expect(written).toContain('thu-nghiem');
    expect(stdout).not.toHaveBeenCalled();
  });
});

describe('ops-cli: điểm vào tiến trình', () => {
  it('SPEC-4/AC-37: nạp main ở ngữ cảnh không phải CommonJS khi được gọi trực tiếp thì báo lỗi và exit code 1, không thoát 0 im lặng', async () => {
    const argv = process.argv;
    const exitCode = process.exitCode;
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      process.argv = [argv[0]!, join('x', 'ops-cli', 'main.js'), 'alert-test'];
      vi.resetModules();
      await import('../../src/ops-cli/main');
      expect(process.exitCode).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('node dist/ops-cli/main.js'));
    } finally {
      process.argv = argv;
      process.exitCode = exitCode;
      vi.restoreAllMocks();
    }
  });

  describe('tiến trình con trên bản biên dịch (node dist/ops-cli/main.js <lệnh>)', () => {
    const apiRoot = resolve(__dirname, '../..');
    // Trong node_modules của api để mã biên dịch tìm được phụ thuộc và git bỏ qua.
    const cacheRoot = join(apiRoot, 'node_modules', '.cache');
    let outDir: string;
    let entry: string;

    beforeAll(() => {
      mkdirSync(cacheRoot, { recursive: true });
      const work = mkdtempSync(join(cacheRoot, 'ops-cli-'));
      outDir = join(work, 'dist');
      writeFileSync(
        join(work, 'tsconfig.json'),
        JSON.stringify({
          extends: join(apiRoot, 'tsconfig.json'),
          compilerOptions: { outDir, rootDir: join(apiRoot, 'src'), noEmit: false },
          include: [join(apiRoot, 'src/ops-cli/main.ts')],
          exclude: [],
        }),
      );
      const tsc = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', join(work, 'tsconfig.json')], {
        encoding: 'utf8',
      });
      if (tsc.status !== 0) throw new Error(`tsc lỗi: ${tsc.stdout}${tsc.stderr}`);
      entry = join(outDir, 'ops-cli', 'main.js');
    }, 120_000);
    afterAll(() => rmSync(resolve(outDir, '..'), { recursive: true, force: true }));

    const run = (...args: string[]) => {
      // Không để CONFIG_FILE của môi trường chạy test lọt vào tiến trình con.
      const env = { ...process.env };
      delete env.CONFIG_FILE;
      return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', env, timeout: 30_000 });
    };

    it('SPEC-4/AC-37: không lệnh thì exit 2 và in usage', () => {
      const r = run();
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('Usage');
    });

    it('SPEC-4/AC-37: lệnh lạ thì exit 2', () => {
      expect(run('khong-biet').status).toBe(2);
    });

    it('SPEC-4/AC-37: alert-test khi thiếu cấu hình thì exit 1 và log JSON ra stderr, stdout trống', () => {
      const r = run('alert-test');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('config_file_missing');
      expect(r.stdout).toBe('');
    });

    it('SPEC-4/AC-37: alert-test có tham số thừa thì exit 2', () => {
      expect(run('alert-test', '--them').status).toBe(2);
    });
  });
});
