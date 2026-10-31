import 'reflect-metadata';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { AlertSender, type AlertContent, type AlertMessage, type AlertTransport } from '../../src/alerts/alert-sender';
import type { AppConfig } from '../../src/common/config/config.schema';
import { createLogger } from '../../src/common/logging/logger';
import { createPipelineAlertCommand, PIPELINE_ALERT_STAGES } from '../../src/ops-cli/pipeline-alert.command';
import { defaultCommands, runOpsCli, type CliIo } from '../../src/ops-cli/main';

// Địa chỉ dưới đây chỉ là giá trị thử (ghép lúc chạy); test không gọi SES thật.
const address = (local: string): string => [local, 'example.test'].join('@');
const OPS = address('ops');
const FROM = address('from-sender');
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

// Bộ gửi thật (AlertSender) trên đường gửi giả: kiểm cả địa chỉ nhận là ops.mailbox.
function setup(transport: AlertTransport) {
  const cap = capture();
  const sender = new AlertSender(config, FROM, transport, cap.logger);
  const createSender = vi.fn(() => sender);
  const commands = [createPipelineAlertCommand({ createSender, logger: cap.logger })];
  return { ...cap, createSender, run: (argv: string[]) => runOpsCli(argv, commands, cap.io) };
}

describe('ops-cli pipeline-alert', () => {
  it('SPEC-4/AC-05: bước 2 của pipeline lỗi thì hộp thư vận hành nhận đúng một cảnh báo chỉ mang run_id, tên môi trường và tên giai đoạn, lệnh thoát 0', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    const code = await t.run(['pipeline-alert', '9876543210', '--env=staging', '--stage=unit']);

    expect(code).toBe(0);
    expect(transport.sent).toHaveLength(1);
    const message = transport.sent[0]!;
    expect(message).toMatchObject({ from: FROM, to: OPS });
    for (const field of [message.subject, message.text]) {
      expect(field).toContain('9876543210');
      expect(field).toContain('staging');
      expect(field).toContain('unit');
    }
    expect(t.err).toEqual([]);
    expect(t.out.join('\n')).not.toContain(OPS);
  });

  it('SPEC-4/AC-05: tiêu đề và nội dung là câu cố định, chỉ ba giá trị run_id, env, stage thay đổi (không dữ liệu nào khác)', async () => {
    const first = new FakeTransport();
    const second = new FakeTransport();
    await setup(first).run(['pipeline-alert', '111', '--env=staging', '--stage=unit']);
    await setup(second).run(['pipeline-alert', '222333', '--env=production', '--stage=build-push']);

    const normalise = (content: AlertContent, runId: string, env: string, stage: string) =>
      [content.subject, content.text].map((s) => s.split(runId).join('<R>').split(env).join('<E>').split(stage).join('<S>'));
    expect(normalise(first.sent[0]!, '111', 'staging', 'unit')).toEqual(
      normalise(second.sent[0]!, '222333', 'production', 'build-push'),
    );
    // Phần cố định không mang địa chỉ hay dữ liệu môi trường.
    for (const fixed of normalise(first.sent[0]!, '111', 'staging', 'unit')) {
      expect(fixed).toContain('<R>');
      expect(fixed).not.toContain(OPS);
      expect(fixed).not.toMatch(/https?:|@/);
    }
  });

  it.each(PIPELINE_ALERT_STAGES)('SPEC-4/AC-05: giai đoạn %s trong danh sách cố định được nhận và gửi đúng một thư', async (stage) => {
    const transport = new FakeTransport();
    const t = setup(transport);

    expect(await t.run(['pipeline-alert', '5', '--env=staging', `--stage=${stage}`])).toBe(0);
    expect(transport.sent).toHaveLength(1);
  });

  it('SPEC-4/AC-05: danh sách giai đoạn cố định gồm các job của workflow release và unknown', () => {
    expect([...PIPELINE_ALERT_STAGES]).toEqual(
      expect.arrayContaining([
        'heartbeat-checks',
        'secret-scan',
        'unit',
        'build-push',
        'record-built',
        'deploy-staging',
        'isolation',
        'e2e',
        'smoke',
        'staging-ok',
        'heartbeat-deploy-production',
        'deploy-production',
        'heartbeat-live-check',
        'live-check',
        'finish',
        'unknown',
      ]),
    );
  });

  it('SPEC-4/AC-05: giai đoạn ngoài danh sách cố định thì thoát đúng 2, không dựng bộ gửi và không gửi gì', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    for (const stage of ['khong-biet', 'config-check', 'UNIT', 'unit;id', '$(id)', "u'x", 'unit ', '', 'unit\nunit']) {
      expect(await t.run(['pipeline-alert', '5', '--env=staging', `--stage=${stage}`])).toBe(2);
    }
    expect(t.createSender).not.toHaveBeenCalled();
    expect(transport.sent).toEqual([]);
    expect(t.err.join('\n')).toContain('Usage');
  });

  it('SPEC-4/AC-05: run_id không phải 1 đến 20 chữ số thì thoát đúng 2, không dựng bộ gửi', async () => {
    const t = setup(new FakeTransport());

    for (const runId of ['', 'abc', '12a', '-1', '1.5', '0x10', '123456789012345678901', '1 2', '１２３', '12\n', '1;id', '$(id)']) {
      expect(await t.run(['pipeline-alert', runId, '--env=staging', '--stage=unit'])).toBe(2);
    }
    expect(t.createSender).not.toHaveBeenCalled();
    // Đúng 20 chữ số vẫn hợp lệ.
    expect(await t.run(['pipeline-alert', '12345678901234567890', '--env=staging', '--stage=unit'])).toBe(0);
  });

  it('SPEC-4/AC-05: tên môi trường sai định dạng thì thoát đúng 2, không dựng bộ gửi', async () => {
    const t = setup(new FakeTransport());

    for (const env of ['', 'Staging', '1abc', '-a', 'a_b', 'a'.repeat(33), 'a;id', '$(id)', "a'b", 'a b']) {
      expect(await t.run(['pipeline-alert', '5', `--env=${env}`, '--stage=unit'])).toBe(2);
    }
    expect(t.createSender).not.toHaveBeenCalled();
    expect(await t.run(['pipeline-alert', '5', `--env=${'a'.repeat(32)}`, '--stage=unit'])).toBe(0);
  });

  it('SPEC-4/AC-05: cờ thiếu, lặp, lạ, sai dạng hay tham số thừa thì thoát đúng 2, không dựng bộ gửi và không gửi gì', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);
    const cases: string[][] = [
      [],
      ['5'],
      ['5', '--env=staging'],
      ['5', '--stage=unit'],
      ['--env=staging', '--stage=unit'],
      ['5', '--env=staging', '--env=staging', '--stage=unit'],
      ['5', '--env=staging', '--stage=unit', '--stage=unit'],
      ['5', '--env=staging', '--stage=unit', '--them=x'],
      ['5', '--env=staging', '--stage=unit', 'thua'],
      ['5', '--env=staging', '--stage=unit', '6'],
      ['5', '--env', 'staging', '--stage', 'unit'],
      ['5', '--env=staging', '--stage'],
      ['5', '--env=staging', '--Stage=unit'],
      ['5', '--env=staging', '-stage=unit'],
      ['5', 'staging', 'unit'],
    ];
    for (const args of cases) expect(await t.run(['pipeline-alert', ...args]), JSON.stringify(args)).toBe(2);
    expect(t.createSender).not.toHaveBeenCalled();
    expect(transport.sent).toEqual([]);
  });

  it('SPEC-4/AC-05: cờ đứng theo thứ tự bất kỳ sau run_id', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    expect(await t.run(['pipeline-alert', '5', '--stage=smoke', '--env=staging'])).toBe(0);
    expect(transport.sent[0]!.text).toContain('smoke');
    expect(transport.sent[0]!.text).toContain('staging');
  });

  it('SPEC-4/AC-05: send trả false thì thoát 1, log mã lý do cố định và không lộ địa chỉ hay chi tiết lỗi SES', async () => {
    const failure = Object.assign(new Error(`SES từ chối ${OPS} arn:aws:ses:xx secret-detail`), { name: 'MessageRejected' });
    const t = setup(new FakeTransport(failure));

    const code = await t.run(['pipeline-alert', '5', '--env=staging', '--stage=unit']);

    expect(code).toBe(1);
    expect(t.logged().some((entry) => entry.reason === 'send_failed')).toBe(true);
    expect(t.err.join('\n')).toContain('pipeline-alert');
    const shown = t.err.join('\n') + t.out.join('\n') + t.log();
    for (const secret of [OPS, FROM, 'secret-detail', 'arn:aws']) expect(shown).not.toContain(secret);
    expect(t.err.join('\n') + t.out.join('\n')).not.toContain('MessageRejected');
  });

  it('SPEC-4/AC-05: send ném lỗi thì thoát 1, log mã lý do cố định và không lộ chi tiết', async () => {
    const cap = capture();
    const send = vi.fn().mockRejectedValue(new Error(`chi-tiet-noi-bo ${OPS} postgres://u:p@h/db`));
    const command = createPipelineAlertCommand({ createSender: () => ({ send }), logger: cap.logger });

    const code = await runOpsCli(['pipeline-alert', '5', '--env=staging', '--stage=unit'], [command], cap.io);

    expect(code).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(cap.logged().some((entry) => entry.reason === 'send_error')).toBe(true);
    for (const shown of [cap.err.join('\n'), cap.out.join('\n'), cap.log()]) {
      expect(shown).not.toContain('chi-tiet-noi-bo');
      expect(shown).not.toContain('postgres://');
      expect(shown).not.toContain(OPS);
    }
  });

  it('SPEC-4/AC-05: send trả giá trị khác true (không phải boolean true) thì thoát 1', async () => {
    const cap = capture();
    const send = vi.fn().mockResolvedValue('true');
    const command = createPipelineAlertCommand({
      createSender: () => ({ send }) as unknown as Pick<AlertSender, 'send'>,
      logger: cap.logger,
    });

    expect(await runOpsCli(['pipeline-alert', '5', '--env=staging', '--stage=unit'], [command], cap.io)).toBe(1);
  });

  it('SPEC-4/AC-05: bộ gửi dựng lỗi thì thoát 1, log mã lý do cố định và không lộ chi tiết', async () => {
    const cap = capture();
    const command = createPipelineAlertCommand({
      createSender: () => {
        throw new Error('chi-tiet-noi-bo postgres://u:p@h/db');
      },
      logger: cap.logger,
    });

    const code = await runOpsCli(['pipeline-alert', '5', '--env=staging', '--stage=unit'], [command], cap.io);

    expect(code).toBe(1);
    expect(cap.logged()[0]).toMatchObject({ reason: 'setup_failed' });
    for (const shown of [cap.err.join('\n'), cap.log()]) {
      expect(shown).not.toContain('chi-tiet-noi-bo');
      expect(shown).not.toContain('postgres://');
    }
  });

  it('SPEC-4/AC-05: mỗi lần gọi gửi đúng một thư, kể cả khi lỗi (không thử lại trong một lần chạy); gọi lại cùng run_id thì gửi lại (không lưu trạng thái)', async () => {
    const failing = vi.fn().mockResolvedValue(false);
    const cap = capture();
    const command = createPipelineAlertCommand({ createSender: () => ({ send: failing }), logger: cap.logger });
    await runOpsCli(['pipeline-alert', '5', '--env=staging', '--stage=unit'], [command], cap.io);
    expect(failing).toHaveBeenCalledTimes(1);

    const transport = new FakeTransport();
    const t = setup(transport);
    await t.run(['pipeline-alert', '5', '--env=staging', '--stage=unit']);
    await t.run(['pipeline-alert', '5', '--env=staging', '--stage=unit']);
    expect(transport.sent).toHaveLength(2);
  });

  it('SPEC-4/AC-05: tiêu đề và nội dung không mang ký tự điều khiển dù giá trị đầu vào cố tình chèn (đã bị từ chối ở cú pháp)', async () => {
    const transport = new FakeTransport();
    const t = setup(transport);

    expect(await t.run(['pipeline-alert', '5\nBcc: x', '--env=staging', '--stage=unit'])).toBe(2);
    expect(await t.run(['pipeline-alert', '5', '--env=staging\r\nBcc: x', '--stage=unit'])).toBe(2);
    expect(transport.sent).toEqual([]);
    await t.run(['pipeline-alert', '5', '--env=staging', '--stage=unit']);
    expect(transport.sent[0]!.subject).not.toMatch(/[\r\n]/);
  });
});

describe('ops-cli pipeline-alert: defaultCommands (đường chạy thật, không tới SES)', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ops-cli-pipeline-alert-'));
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

  async function run(argv: string[], env: Record<string, string | undefined>, settings?: { region: string; fromAddress: string }) {
    const cap = capture();
    const code = await runOpsCli(argv, defaultCommands(env, settings, cap.logger), cap.io);
    return { ...cap, code };
  }
  const ARGS = ['pipeline-alert', '5', '--env=staging', '--stage=unit'];

  it('SPEC-4/AC-05: pipeline-alert được đăng ký vào defaultCommands cùng alert-test và release-state, usage liệt kê cú pháp', async () => {
    const names = defaultCommands({}, undefined, capture().logger).map((command) => command.name);
    expect(names).toEqual(expect.arrayContaining(['alert-test', 'release-state', 'pipeline-alert']));
    expect(new Set(names).size).toBe(names.length);

    const r = await run([], {});
    expect(r.code).toBe(2);
    expect(r.err.join('\n')).toContain('pipeline-alert <run_id> --env=<env> --stage=<stage>');
  });

  it('SPEC-4/AC-05: thiếu CONFIG_FILE thì thoát 1 và log config_file_missing', async () => {
    const r = await run(ARGS, {}, { region: REGION, fromAddress: FROM });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'config_file_missing' });
    expect(r.err.join('\n')).toContain('pipeline-alert');
    expect(r.err.join('\n')).toContain('CONFIG_FILE');
  });

  it('SPEC-4/AC-05: tệp cấu hình sai thì thoát 1 và log config_invalid, không lộ giá trị cấu hình', async () => {
    const file = join(dir, 'invalid.yaml');
    writeFileSync(file, ['ops:', `  mailbox: ${OPS}`, 'web:', '  origin: https://gia-tri-bi-mat.example.test/duong-dan', 'http:', '  body_limit_bytes: 1'].join('\n'));

    const r = await run(ARGS, { CONFIG_FILE: file }, { region: REGION, fromAddress: FROM });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'config_invalid' });
    for (const shown of [r.err.join('\n'), r.log()]) {
      expect(shown).not.toContain('gia-tri-bi-mat');
      expect(shown).not.toContain(OPS);
    }
  });

  it('SPEC-4/AC-05: cấu hình đủ nhưng chưa có nguồn region và địa chỉ gửi SES thì thoát 1, log sender_settings_missing (fail-closed)', async () => {
    const file = join(dir, 'valid.yaml');
    writeFileSync(file, validYaml);

    const r = await run(ARGS, { CONFIG_FILE: file });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'sender_settings_missing' });
    expect(r.err.join('\n')).toContain('pipeline-alert');
    expect(r.log()).not.toContain(OPS);
  });

  it('SPEC-4/AC-05: địa chỉ gửi sai thì thoát 1, log sender_invalid và không lộ giá trị', async () => {
    const file = join(dir, 'valid2.yaml');
    writeFileSync(file, validYaml);

    const r = await run(ARGS, { CONFIG_FILE: file }, { region: REGION, fromAddress: 'gia-tri-sai-rieng' });

    expect(r.code).toBe(1);
    expect(r.logged()[0]).toMatchObject({ reason: 'sender_invalid' });
    for (const shown of [r.err.join('\n'), r.log()]) expect(shown).not.toContain('gia-tri-sai-rieng');
  });

  it('SPEC-4/AC-05: cú pháp sai thì thoát 2 trước khi đọc CONFIG_FILE', async () => {
    const r = await run(['pipeline-alert', '5', '--env=staging', '--stage=khong-biet'], {});

    expect(r.code).toBe(2);
    expect(r.log()).toBe('');
  });
});

// Đối chiếu với workflow thật: job `alert` của release.yml chọn tên stage từ danh sách `name=$RESULT_...` trong bước alert,
// và lệnh chỉ nhận tên thuộc PIPELINE_ALERT_STAGES. Hai bên lệch nhau thì lỗi ở job đó làm lệnh exit 2 và không có thư.
describe('ops-cli pipeline-alert: đối chiếu với .github/workflows/release.yml', () => {
  interface WorkflowJob {
    needs?: string | string[];
    steps: { name?: string; run?: string }[];
  }
  const workflow = parse(readFileSync(resolve(__dirname, '../../../../.github/workflows/release.yml'), 'utf8')) as {
    jobs: Record<string, WorkflowJob>;
  };
  const alertJob = workflow.jobs.alert!;
  const selectorRun = alertJob.steps.find((step) => step.name === 'alert')?.run ?? '';
  // Tên các job mà bước alert xét kết quả: "<job>=$RESULT_<JOB>".
  const selectable = [...selectorRun.matchAll(/"([a-z][a-z0-9-]*)=\$RESULT_[A-Z0-9_]+"/g)].map((match) => match[1]!);
  // Job không phải một giai đoạn có thể báo lỗi: config-check lỗi thì không cảnh báo (begin bị bỏ qua), end-on-failure chạy sau.
  const NOT_STAGES = ['config-check', 'alert', 'end-on-failure'];
  const alertNeeds = [alertJob.needs ?? []].flat();

  it('SPEC-4/AC-05: bước alert của release.yml có danh sách tên stage để chọn (không rỗng, không trùng)', () => {
    expect(selectable.length).toBeGreaterThan(0);
    expect(new Set(selectable).size).toBe(selectable.length);
  });

  it('SPEC-4/AC-05: mọi tên stage mà job alert có thể truyền đều thuộc PIPELINE_ALERT_STAGES (nếu không, lỗi ở job đó không có thư)', () => {
    const accepted: readonly string[] = PIPELINE_ALERT_STAGES;
    expect(selectable.filter((name) => !accepted.includes(name))).toEqual([]);
  });

  it('SPEC-4/AC-05: mọi tên trong PIPELINE_ALERT_STAGES là job có thật mà alert xét (trừ unknown), không còn tên cũ', () => {
    expect(PIPELINE_ALERT_STAGES.filter((name) => name !== 'unknown' && !selectable.includes(name))).toEqual([]);
  });

  it('SPEC-4/AC-05: danh sách tên trong bước alert chứa mọi job mà alert.needs chứa (trừ config-check, alert, end-on-failure), và ngược lại; thêm job mới thì phải cập nhật cả hai', () => {
    const needsStages = alertNeeds.filter((name) => !NOT_STAGES.includes(name));
    expect(needsStages.filter((name) => !selectable.includes(name))).toEqual([]);
    expect(selectable.filter((name) => !needsStages.includes(name))).toEqual([]);
  });

  it('SPEC-4/AC-05: mọi job của workflow (trừ config-check, alert, end-on-failure) đều nằm trong alert.needs, để không job nào lỗi mà không cảnh báo', () => {
    const jobIds = Object.keys(workflow.jobs).filter((name) => !NOT_STAGES.includes(name));
    expect(jobIds.filter((name) => !alertNeeds.includes(name))).toEqual([]);
  });
});
