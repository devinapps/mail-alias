import type { Logger } from 'pino';
import type { AlertSender, AlertContent } from '../alerts/alert-sender';
import { AlertTestSetupError, type AlertTestSetupReason } from './alert-test.command';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';

// Exit code theo OpsCommand.run: 0 thành công, 1 lỗi khi chạy, 2 dùng sai.
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

// Tên các job của workflow release (.github/workflows/release.yml) mà job `alert` có thể truyền (danh sách `name=$RESULT_...`
// trong bước alert), theo thứ tự chuỗi job, cộng `unknown`. `begin` có trong danh sách: `alert` vẫn chạy khi `begin` lỗi
// (run khác đang giữ khóa) vì điều kiện của nó là `needs.begin.result != 'skipped'`. `config-check` không có: lỗi ở đó thì
// `begin` bị bỏ qua nên không cảnh báo. Danh sách cố định nên không có chuỗi tự do nào vào thư. Khi workflow thêm hay đổi
// tên job (PLAN-1/TK-43...) thì danh sách này và danh sách trong bước alert phải sửa cùng lúc: test đối chiếu
// pipeline-alert.test.ts đỏ nếu hai bên lệch nhau.
export const PIPELINE_ALERT_STAGES = [
  'begin',
  'heartbeat-checks',
  'secret-scan',
  'unit',
  'build-push',
  'record-built',
  'heartbeat-deploy-staging',
  'deploy-staging',
  'heartbeat-isolation',
  'isolation',
  'heartbeat-e2e',
  'e2e',
  'heartbeat-smoke',
  'smoke',
  'staging-ok',
  'heartbeat-deploy-production',
  'deploy-production',
  'heartbeat-live-check',
  'live-check',
  'finish',
  'staging-failed',
  'unknown',
] as const;

export type PipelineAlertStage = (typeof PIPELINE_ALERT_STAGES)[number];

const USAGE = 'pipeline-alert <run_id> --env=<env> --stage=<stage>';

const RUN_ID_PATTERN = /^\d{1,20}$/;
// Cùng định dạng tên môi trường với release-state và ssm-run.sh.
const ENV_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

interface PipelineAlertArgs {
  runId: string;
  env: string;
  stage: PipelineAlertStage;
}

// Cú pháp chặt: đúng ba tham số (run_id và hai cờ), `--env=` và `--stage=` mỗi cờ một lần theo thứ tự bất kỳ (đúng ba
// tham số mà thiếu một cờ thì cờ kia lặp, nên lặp cờ cũng bị từ chối ở bước kiểm thiếu). Sai thì trả undefined.
function parseArgs(args: readonly string[]): PipelineAlertArgs | undefined {
  if (args.length !== 3) return undefined;
  const [runId, ...flags] = args as [string, string, string];
  if (!RUN_ID_PATTERN.test(runId)) return undefined;
  let env: string | undefined;
  let stage: string | undefined;
  for (const flag of flags) {
    if (flag.startsWith('--env=')) env = flag.slice('--env='.length);
    else if (flag.startsWith('--stage=')) stage = flag.slice('--stage='.length);
    else return undefined;
  }
  if (env === undefined || !ENV_PATTERN.test(env)) return undefined;
  if (stage === undefined || !(PIPELINE_ALERT_STAGES as readonly string[]).includes(stage)) return undefined;
  return { runId, env, stage: stage as PipelineAlertStage };
}

// Câu cố định; ba giá trị đã qua kiểm định dạng là dữ liệu duy nhất của thư (không địa chỉ, không dữ liệu không tin cậy).
function buildContent({ runId, env, stage }: PipelineAlertArgs): AlertContent {
  return {
    subject: `Cảnh báo pipeline release: lỗi ở giai đoạn ${stage}, môi trường ${env}, run ${runId}`,
    text: `Pipeline release dừng vì lỗi ở giai đoạn ${stage}. Môi trường: ${env}. Mã run: ${runId}.`,
  };
}

const SETUP_SCREEN_MESSAGES: Record<AlertTestSetupReason | 'setup_failed', string> = {
  config_file_missing: 'pipeline-alert: thiếu biến môi trường CONFIG_FILE (đường dẫn tới tệp cấu hình của môi trường)',
  config_invalid: 'pipeline-alert: tệp cấu hình của môi trường không đọc được hoặc không hợp lệ, xem log để biết tên khóa',
  sender_settings_missing:
    'pipeline-alert: chưa có nguồn cấu hình region và địa chỉ gửi của SES (khóa cấu hình chưa được chốt), chưa gửi được',
  sender_invalid: 'pipeline-alert: region hoặc địa chỉ gửi của SES không hợp lệ',
  setup_failed: 'pipeline-alert: không dựng được bộ gửi cảnh báo, xem log để biết lý do',
};

export interface PipelineAlertDeps {
  createSender(): Pick<AlertSender, 'send'>;
  // Logger của CLI (stderr); AlertSender dùng logger riêng được truyền lúc dựng.
  logger: Logger;
}

// DSN-1/API-98 (SPEC-4/R-02): job `alert` của workflow release gọi lệnh này khi một giai đoạn lỗi; gửi ĐÚNG MỘT thư tới
// ops.mailbox qua AlertSender (SES, DSN-1/DEC-13), không thử lại. Lệnh KHÔNG idempotent theo run_id và không lưu trạng thái:
// mỗi lần gọi là một thư, workflow bảo đảm mỗi run gọi tối đa một lần. Lỗi gửi chỉ ghi log mã lý do cố định rồi thoát 1,
// màn hình và log không mang địa chỉ, region hay chi tiết lỗi SES.
export function createPipelineAlertCommand({ createSender, logger }: PipelineAlertDeps): OpsCommand {
  return {
    name: 'pipeline-alert',
    usage: USAGE,
    async run(args: string[], io: CliIo): Promise<number> {
      const parsed = parseArgs(args);
      if (!parsed) {
        io.err(`Usage: ops-cli ${USAGE}`);
        return EXIT_USAGE;
      }
      let sender: Pick<AlertSender, 'send'>;
      try {
        sender = createSender();
      } catch (error) {
        const setup = error instanceof AlertTestSetupError ? error : undefined;
        const reason = setup?.reason ?? 'setup_failed';
        logger.error(
          { reason, ...(setup && setup.configKeys.length > 0 ? { configKeys: setup.configKeys } : {}) },
          'Không dựng được bộ gửi cảnh báo pipeline',
        );
        io.err(SETUP_SCREEN_MESSAGES[reason]);
        return EXIT_FAILURE;
      }
      const context = { runId: parsed.runId, env: parsed.env, stage: parsed.stage };
      let delivered: unknown;
      try {
        delivered = await sender.send(buildContent(parsed));
      } catch {
        logger.error({ reason: 'send_error', ...context }, 'Gửi cảnh báo pipeline lỗi');
        io.err('pipeline-alert: gửi cảnh báo thất bại, xem log để biết thêm');
        return EXIT_FAILURE;
      }
      if (delivered !== true) {
        logger.error({ reason: 'send_failed', ...context }, 'Gửi cảnh báo pipeline thất bại');
        io.err('pipeline-alert: gửi cảnh báo thất bại qua kênh SES, xem log để biết thêm');
        return EXIT_FAILURE;
      }
      io.out(`pipeline-alert: đã gửi cảnh báo giai đoạn ${parsed.stage} tới hộp thư vận hành`);
      return EXIT_OK;
    },
  };
}
