import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { Sleep } from './backoff';
import type { CutoverPorts } from './cutover-ports';
import type { ImportRunRepository } from './import-run.repository';

export type CutoverStepName = 'copy' | 'rename' | 'wait_address' | 'add_alias' | 'catch_up_copy';

export interface CutoverStep {
  step: CutoverStepName;
  at: string;
  test_mail_delivered?: boolean;
  renamed_address?: string;
  catch_up_run_id?: string;
}

const WAIT_POLL_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sum = (counts: Record<string, number>): number => Object.values(counts).reduce((a, b) => a + b, 0);

// DSN-1/API-84, DSN-1/RZ-71: chuyển địa chỉ theo thứ tự chép, đổi tên, chờ, thêm alias, chép bù; bước Google qua CutoverPorts.
export class CutoverService {
  private readonly sleep: Sleep;

  constructor(
    private readonly pool: Pool,
    private readonly runs: Pick<ImportRunRepository, 'find'>,
    private readonly ports: CutoverPorts,
    // Chép thật (ImportCopyService.start): trả id lượt chạy mới.
    private readonly copy: (source: string, targetAliasId: string) => Promise<string>,
    options: { sleep?: Sleep } = {},
  ) {
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async run(runId: string): Promise<{ steps: CutoverStep[] }> {
    if (!UUID.test(runId)) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const { rows } = await this.pool.query<{ source: string; target_alias_id: string | null; hub_address: string | null; kind: string; dry_run: boolean }>(
      `SELECT r.source, r.target_alias_id, h.address AS hub_address, r.kind, r.dry_run
       FROM import_run r LEFT JOIN account a ON a.id = r.target_alias_id LEFT JOIN hub h ON h.id = a.hub_id WHERE r.id = $1`,
      [runId],
    );
    const row = rows[0];
    const run = await this.runs.find(runId);
    if (row === undefined || run === undefined || row.kind !== 'import') throw new AppError(ErrorCode.NOT_FOUND, 404);
    // SPEC-3/R-27: bước chép phải xong (lượt chạy thật, trạng thái done) trước khi đổi tên.
    if (row.dry_run || run.status !== 'done' || row.target_alias_id === null || row.hub_address === null) throw new AppError(ErrorCode.CONFLICT, 409);
    // SPEC-3/R-27: số đếm theo thư mục nguồn phải bằng tổng đã chép cộng số báo bỏ qua.
    if (run.errors > 0 || sum(run.source_counts) !== sum(run.view_counts) + run.skipped) throw new AppError(ErrorCode.CONFLICT, 409);
    const address = row.source;
    // SPEC-3/R-28: MX, SPF chưa đạt thì không bắt đầu đổi tên.
    if (!(await this.ports.dnsReady(address))) throw new AppError(ErrorCode.CONFLICT, 409);

    const steps: CutoverStep[] = [];
    const now = (): string => new Date().toISOString();
    // SPEC-3/AC-83: thư thử sau mỗi bước chép, đổi tên, thêm alias.
    const probe = async (): Promise<boolean> => (await this.ports.sendTestMail(address)).delivered;

    steps.push({ step: 'copy', at: now(), test_mail_delivered: await probe() });

    // SPEC-3/R-27: đổi tên, không xóa, tài khoản cũ.
    const { renamedAddress } = await this.ports.renameOldAccount(address);
    await this.setStatus(runId, 'renamed');
    steps.push({ step: 'rename', at: now(), renamed_address: renamedAddress, test_mail_delivered: await probe() });

    // SPEC-3/R-27: chờ tới khi địa chỉ không còn trỏ về tài khoản cũ rồi mới thêm alias.
    while (await this.ports.addressPointsToOldAccount(address)) await this.sleep(WAIT_POLL_MS);
    steps.push({ step: 'wait_address', at: now() });

    await this.ports.addAliasToHub(address, row.hub_address);
    await this.setStatus(runId, 'alias_added');
    steps.push({ step: 'add_alias', at: now(), test_mail_delivered: await probe() });

    // SPEC-3/R-27, DSN-1/RZ-71: chép bù thư tới tài khoản cũ trong lúc chờ; kiểm trùng Message-ID nên thư đã chép không chép lại.
    const catchUpRunId = await this.copy(renamedAddress, row.target_alias_id);
    await this.pool.query("UPDATE import_run SET status = 'cutover_done', cutover_at = now() WHERE id = $1", [runId]);
    steps.push({ step: 'catch_up_copy', at: now(), catch_up_run_id: catchUpRunId });
    return { steps };
  }

  private async setStatus(runId: string, status: string): Promise<void> {
    await this.pool.query('UPDATE import_run SET status = $2 WHERE id = $1', [runId, status]);
  }
}
