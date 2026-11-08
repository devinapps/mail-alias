import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { AlertSender } from '../../alerts/alert-sender';
import { skipAudit } from '../../audit/admin-audit.interceptor';
import { GmailApiError, type GmailMailClient } from '../../google/gmail-mail.client';
import type { GmailMailboxRef } from '../../google/gmail-mail.types';
import type { PasswordHasher } from '../../auth/password-hasher';
import { validatePasswordPolicy } from '../../auth/password-policy';
import { invalidAccountInput } from '../../accounts/create-account.validator';
import { ACCOUNT_ADDRESS_EXISTS } from '../../accounts/admin-login.service';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { withTransaction } from '../../db/transaction';
import type { DirectoryClient } from '../../google/directory.client';
import { GoogleNotFoundError } from '../../google/google-errors';
import { GOOGLE_FLOW } from '../../google/google-flow';
import type { ImportCopyService } from '../../mail-import/import-copy.service';
import { confirmWithReadBack, googleErrorInfo, retryWithBackoff, systemClock, type ReadBackClock } from '../../google/read-back';
import type { AddressLock } from '../address-lock';
import type { HubLoadReader } from '../hub-load.reader';
import type { HubRepository, HubRow } from '../hub.repository';
import type { CopyPort, CopyResult } from '../move/copy.port';
import type { ReadyService } from '../ready.service';
import { HUB_FULL_CODE, HUB_UNAVAILABLE_CODE, type SlotReservationService } from '../slot-reservation.service';
import { toStepFailure } from '../step-executor';
import type { ProvisioningStep, ProvisioningStepContext } from '../steps/group.step';

// SPEC-2/R-18: quá giới hạn chép mà còn phần chưa chép (kết quả liệt kê phần chưa chép).
export const CONVERT_COPY_INCOMPLETE_CODE = 'CONVERT_COPY_INCOMPLETE';
// SPEC-2/R-18, DSN-1/API-51: hub chưa giữ địa chỉ hoặc bản sao chưa kiểm, không xóa tài khoản cũ.
export const CONVERT_OLD_ACCOUNT_NOT_SAFE_CODE = 'CONVERT_OLD_ACCOUNT_NOT_SAFE';
// SPEC-2/R-18: Google vẫn liệt kê địa chỉ cũ là alias của tài khoản đã đổi tên sau hạn đọc lại.
export const CONVERT_AUTO_ALIAS_REMAINS_CODE = 'CONVERT_AUTO_ALIAS_REMAINS';

// SPEC-2/R-18: thư thử không tới hộp thư đang giữ địa chỉ trong 5 phút.
export const CONVERT_PROBE_NOT_ARRIVED_CODE = 'CONVERT_PROBE_NOT_ARRIVED';

// SPEC-2/R-18, DSN-1/RZ-39: tối đa 5 lượt chép hoặc 60 phút.
export const COPY_MAX_PASSES = 5;
export const COPY_MAX_MS = 60 * 60_000;
const COPY_ITEMS = ['mail', 'calendar', 'files'];

// DSN-1/RZ-39: tên bước theo thứ tự cố định, ghi vào conversion.step khi bước xong.
export const CONVERSION_STEPS = ['reserved', 'copied', 'probe1', 'renamed', 'probe2', 'released', 'attached', 'probe3', 'caught_up'] as const;
export type ConversionStepName = (typeof CONVERSION_STEPS)[number];
// SPEC-2/R-18, DSN-1/RZ-39: thư thử 1, 2, 3 mang header này ("<job id>:<số bước>"); đạt khi thấy trong 5 phút từ lần gửi đầu, gửi lại mỗi phút.
export const PROBE_HEADER = 'X-Mail-Alias-Probe';
export const PROBE_LIMIT_MS = 5 * 60_000;
const PROBE_RESEND_MS = 60_000;
const PROBE_POLL_MS = 10_000;
// Phần chưa chép là thư mang dạng "mail:<id thư nguồn>"; accepted_message_ids lưu id không có tiền tố.
const MAIL_PREFIX = 'mail:';

// SPEC-2/R-18, DSN-1/RZ-39 (MVP): ProvisioningModule cấp bản này thay CopyPort; không chép lịch và file, job ghi conversion.calendar_files_not_copied.
export const NO_CALENDAR_FILE_COPY: CopyPort = { copy: async () => ({ uncopied: [] }) };
// SPEC-2/AC-168: câu cảnh báo của hộp thoại xóa tài khoản cũ khi lịch và file chưa chép.
const CALENDAR_FILES_NOT_COPIED_LINE = 'Lịch và file chưa chép';

export type ConversionStep =
  | { step: 'copy' | 'catch_up_copy'; from: string; to: string; items: string[] }
  | { step: 'rename'; from: string; to: string }
  | { step: 'remove_auto_alias'; from: string; address: string }
  | { step: 'add_to_hub'; address: string; hub: string }
  | { step: 'ready_checks'; address: string };

export interface ConvertToAliasDeps {
  pool: Pool;
  addressLock: Pick<AddressLock, 'run'>;
  slots: Pick<SlotReservationService, 'reserve' | 'reserveExisting' | 'releaseOnCompletion'>;
  hubs: Pick<HubRepository, 'listAll' | 'countHeldSlots'>;
  loads: Pick<HubLoadReader, 'read'>;
  hasher: Pick<PasswordHasher, 'hash'>;
  directory: Pick<DirectoryClient, 'getUser' | 'updateUserPrimaryEmail' | 'listUserAliases' | 'deleteUserAlias' | 'deleteUser'>;
  // Bước `group` (DSN-1/RZ-26) và `send_as` của cấp phát; hai thư thử của SPEC-2/R-07 qua ReadyService (DSN-1/RZ-28).
  group: ProvisioningStep;
  sendAs: ProvisioningStep;
  ready: Pick<ReadyService, 'check'>;
  // Lịch và file (DSN-1/RZ-39): nguồn là hộp thư nhân viên (lượt đầu) rồi tài khoản đã đổi tên (chép bù): `fromHubAddress` mang địa chỉ hộp thư nguồn.
  copy: CopyPort;
  // Mail qua CMP-08 (DSN-1/RZ-70, RZ-71): một import_run cho cả chuyển đổi, ghi ở conversion.import_run_id.
  mailCopy: Pick<ImportCopyService, 'copyForConversion'>;
  // SPEC-2/R-18, R-07: thư thử 1, 2, 3 gửi từ hộp thư kiểm tra, tìm ở hộp thư đang giữ địa chỉ.
  probes: { mail: Pick<GmailMailClient, 'sendMessage' | 'listMessages' | 'getMessageMetadata' | 'deleteMessage'>; mailbox: string };
  alerts?: Pick<AlertSender, 'send'>;
  clock?: ReadBackClock;
  // company.timezone: ngày trong tên đổi (SPEC-2/R-18).
  timeZone: string;
}

interface ConvertInput {
  employeeAddress: string;
  targetHubId: string;
}

interface Conversion {
  // admin_job của lần chạy này; `conversionId` là khóa dòng conversion (job đầu tiên, chạy lại dùng lại dòng đó).
  jobId: string;
  conversionId: string;
  accountId: string;
  employee: string;
  hub: HubRow;
  renamed: string | null;
  step: ConversionStepName | null;
  accepted: string[];
  // Lần chạy lại (job trước ở error): wait_started_at = thời điểm chạy lại.
  rerun: boolean;
}

interface PreviousAttempt {
  conversionId: string;
  accountId: string;
  hubId: string;
  renamed: string | null;
  step: ConversionStepName | null;
  accepted: string[];
}

class ItemFailure extends Error {
  constructor(
    message: string,
    readonly uncopied: string[] = [],
  ) {
    super(message);
  }
}

class StepFailure extends Error {
  constructor(
    readonly step: ConversionStepName,
    readonly cause: unknown,
  ) {
    super(describe(cause));
  }
}

const UNIQUE_VIOLATION = '23505';
const flow = GOOGLE_FLOW.hub;
const normalize = (address: string): string => address.trim().toLowerCase();

// DSN-1/API-49..51, DSN-1/RZ-39. Lớp không dùng decorator DI, như MoveRunner: module dựng bằng factory.
export class ConvertToAliasService {
  private readonly clock: ReadBackClock;

  constructor(private readonly deps: ConvertToAliasDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  // DSN-1/API-49, SPEC-2/AC-54: chạy thử, chỉ đọc; hub đích hết chỗ thì 409 (SPEC-2/R-11).
  async preview(body: unknown): Promise<{ steps: ConversionStep[]; ok: boolean }> {
    const input = parseInput(body);
    const hub = await this.usableHub(input.targetHubId);
    await this.requireEmployee(input.employeeAddress);
    const google = await this.deps.loads.read(hub.address);
    const load = google.count + (await this.deps.hubs.countHeldSlots(hub.id, google.addresses));
    if (load >= hub.capacity) throw new AppError(HUB_FULL_CODE, 409, { load, capacity: hub.capacity });
    const renamed = await this.chooseRenamed(input.employeeAddress);
    return { steps: plannedSteps(input.employeeAddress, renamed, hub.address), ok: true };
  }

  // DSN-1/API-50: 202 {job_id}. Khóa theo địa chỉ nhân viên giữ suốt job (DSN-1/RZ-39): job id trả khi đã giữ chỗ, job chạy tiếp trong khóa.
  // Chạy lại (job trước ở error): password không bắt buộc, dùng tài khoản alias đã giữ chỗ.
  async start(body: unknown): Promise<string> {
    const input = parseInput(body);
    const accepted = parseAccepted(body);
    const rerun = (await this.previousAttempt(input.employeeAddress)) !== undefined;
    const { displayName, password } = parseAccountFields(body, !rerun);
    const hub = await this.usableHub(input.targetHubId);
    return new Promise<string>((resolve, reject) => {
      this.deps.addressLock
        .run(input.employeeAddress, async () => {
          const previous = await this.previousAttempt(input.employeeAddress);
          // Bước đổi tên đã xong thì địa chỉ không còn là địa chỉ chính của tài khoản nhân viên.
          if (previous === undefined || stepIndex(previous.step) < stepIndex('renamed')) await this.requireEmployee(input.employeeAddress);
          const conversion = await this.prepare(input.employeeAddress, hub, displayName, password, previous, accepted);
          resolve(conversion.jobId);
          await this.run(conversion);
        })
        .catch(reject);
    });
  }

  // DSN-1/API-51, SPEC-2/R-18: bước riêng, chỉ khi hub giữ địa chỉ, bản sao đã kiểm, đã thấy thư thật tới alias, và có xác nhận cảnh báo file.
  async deleteOldAccount(jobId: string, body: unknown): Promise<void> {
    const row = await this.findConversion(jobId);
    if (row === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const confirmed = (body as { confirm_file_ownership_warning?: unknown } | undefined)?.confirm_file_ownership_warning === true;
    // SPEC-2/AC-87: không có xác nhận thì không xóa; thân lỗi mang nội dung hộp thoại để web hiện.
    if (!confirmed) {
      const lines = [
        `Xóa tài khoản ${row.renamed_address ?? row.employee_address} (trước đây là ${row.employee_address})? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.`,
      ];
      // SPEC-2/R-18 (SRC-69#L17): thư đã được xác nhận bỏ sẽ mất cùng tài khoản.
      if (row.accepted_message_ids.length > 0) lines.push(`${row.accepted_message_ids.length} thư không chép được sẽ mất cùng tài khoản này`);
      // SPEC-2/R-18, SPEC-2/AC-168: job chạy với NO_CALENDAR_FILE_COPY.
      if (row.calendar_files_not_copied) lines.push(CALENDAR_FILES_NOT_COPIED_LINE);
      // SPEC-2/R-23 (SRC-81), DSN-1/RZ-44: lời lấy chữ hộp thoại của admin cho job tồn tại không tạo bản ghi audit.
      throw skipAudit(new AppError(ErrorCode.BAD_REQUEST, 400, { confirm_text: lines.join('\n'), confirm_button: 'Xóa' }));
    }
    await this.deps.addressLock.run(row.employee_address, async () => {
      const current = (await this.findConversion(jobId))!;
      if (current.deleted_at !== null) return;
      // SPEC-2/R-18, SPEC-2/AC-55, AC-159, AC-166, SPEC-3/AC-56, AC-82: hub chưa giữ địa chỉ, lần chép bù còn phần chưa chép (thư đã xác nhận bỏ
      // tính là đã xử lý), hoặc chưa thấy thư thật tới alias sau hub_holds_at thì từ chối, tài khoản cũ còn nguyên.
      if (!current.hub_holds || !current.copy_verified || current.renamed_address === null || !(await this.realMailArrived(current))) {
        throw new AppError(CONVERT_OLD_ACCOUNT_NOT_SAFE_CODE, 409);
      }
      try {
        await this.deps.directory.deleteUser(flow, current.renamed_address);
      } catch (error) {
        if (!(error instanceof GoogleNotFoundError)) throw error;
      }
      await this.deps.pool.query('UPDATE conversion SET deleted_at = now() WHERE job_id = $1', [current.job_id]);
    });
  }

  // SPEC-2/R-18, DSN-1/RZ-39: ít nhất một thư thật (không phải thư gửi đi) thuộc alias trong message_index với internalDate sau hub_holds_at.
  // message_index không lưu header X-Mail-Alias-Probe: thư thử bị xóa hẳn ngay khi thấy (probeArrived) nên không bị tính là thư thật.
  private async realMailArrived(row: { account_id: string | null; employee_address: string; hub_holds_at: Date | null }): Promise<boolean> {
    if (row.hub_holds_at === null || row.account_id === null) return false;
    const { rowCount } = await this.deps.pool.query(
      `SELECT 1 FROM message_index m JOIN account a ON a.hub_id = m.hub_id
       WHERE a.id = $1 AND m.internal_date > $2 AND NOT ('SENT' = ANY (m.labels))
         AND EXISTS (SELECT 1 FROM unnest(m.to_addresses || m.cc_addresses || m.delivered_to) AS x(address) WHERE lower(x.address) = $3)
       LIMIT 1`,
      [row.account_id, row.hub_holds_at.getTime(), normalize(row.employee_address)],
    );
    return (rowCount ?? 0) > 0;
  }

  // Theo job_id của dòng conversion, hoặc theo job chạy lại (admin_job_item trỏ cùng tài khoản alias, DSN-1/RZ-39).
  private async findConversion(jobId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) return undefined;
    const { rows } = await this.deps.pool.query<{
      job_id: string;
      account_id: string | null;
      employee_address: string;
      renamed_address: string | null;
      hub_holds: boolean;
      hub_holds_at: Date | null;
      copy_verified: boolean;
      accepted_message_ids: string[];
      deleted_at: Date | null;
      calendar_files_not_copied: boolean;
    }>(
      `SELECT c.job_id, c.account_id, c.employee_address, c.renamed_address, c.hub_holds, c.hub_holds_at, c.copy_verified, c.accepted_message_ids, c.deleted_at,
              c.calendar_files_not_copied
       FROM conversion c
       WHERE c.job_id = $1
          OR c.account_id = (SELECT i.account_id FROM admin_job_item i JOIN admin_job j ON j.id = i.job_id WHERE i.job_id = $1 AND j.kind = 'convert' LIMIT 1)
       ORDER BY c.job_id = $1 DESC LIMIT 1`,
      [jobId],
    );
    return rows[0];
  }

  private async usableHub(hubId: string): Promise<HubRow> {
    const hub = (await this.deps.hubs.listAll()).find((row) => row.id === hubId);
    if (hub === undefined || hub.state !== 'enabled' || hub.retiring) throw new AppError(HUB_UNAVAILABLE_CODE, 409);
    return hub;
  }

  // Địa chỉ phải là địa chỉ chính của một tài khoản Google (hộp thư nhân viên).
  private async requireEmployee(address: string): Promise<void> {
    try {
      if (normalize((await this.deps.directory.getUser(flow, address)).primaryEmail) === address) return;
    } catch (error) {
      if (!(error instanceof GoogleNotFoundError)) throw error;
    }
    throw new AppError(ErrorCode.NOT_FOUND, 404);
  }

  // SPEC-2/R-18: `<local>.old-<yyyymmdd>@<domain>` theo ngày hiện tại ở múi giờ công ty; đã có thì thêm -2, -3...
  private async chooseRenamed(employee: string): Promise<string> {
    const [local, domain] = employee.split('@') as [string, string];
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: this.deps.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(this.clock.now())).replaceAll('-', '');
    for (let suffix = 1; ; suffix += 1) {
      const candidate = `${local}.old-${day}${suffix === 1 ? '' : `-${suffix}`}@${domain}`;
      if (!(await this.addressTaken(candidate))) return candidate;
    }
  }

  private async addressTaken(address: string): Promise<boolean> {
    try {
      await this.deps.directory.getUser(flow, address);
      return true;
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return false;
      throw error;
    }
  }

  // Giữ chỗ kind `convert` (DSN-1/RZ-25, RZ-39) với account alias setup_incomplete, rồi ghi job và dòng conversion (bước `reserved`).
  // Chạy lại (DSN-1/RZ-39): job mới trỏ dòng conversion cũ qua admin_job_item (cùng tài khoản alias), dùng lại tên đã chốt và bước đã xong.
  private async prepare(employee: string, hub: HubRow, displayName: string, password: string, previous: PreviousAttempt | undefined, accepted: string[]): Promise<Conversion> {
    let accountId: string;
    if (previous === undefined) {
      if (accepted.length > 0) throw new AppError(ErrorCode.BAD_REQUEST, 400);
      accountId = await this.reserveNew(employee, hub.id, displayName, await this.deps.hasher.hash(password));
    } else {
      accountId = previous.accountId;
      // DSN-1/API-50: chỉ nhận id thư đã được liệt kê lỗi ở các lần chạy trước của chuyển đổi này.
      if (accepted.length > 0) await this.requireListedErrors(previous.conversionId, accepted);
      if (stepIndex(previous.step) < stepIndex('attached')) {
        if (previous.hubId !== hub.id) await this.deps.pool.query("DELETE FROM slot_reservation WHERE account_id = $1 AND kind = 'convert'", [accountId]);
        await this.deps.slots.reserveExisting({ accountId, address: employee, hubId: hub.id, kind: 'convert' });
        await this.deps.pool.query('UPDATE account SET hub_id = $2 WHERE id = $1', [accountId, hub.id]);
      }
    }
    const now = new Date(this.clock.now());
    return withTransaction(this.deps.pool, async (tx) => {
      const { rows } = await tx.query<{ id: string }>("INSERT INTO admin_job (kind, target_hub_id) VALUES ('convert', $1) RETURNING id", [hub.id]);
      const jobId = rows[0]!.id;
      await tx.query('INSERT INTO admin_job_item (job_id, position, account_id) VALUES ($1, 0, $2)', [jobId, accountId]);
      if (previous === undefined) {
        await tx.query("INSERT INTO conversion (job_id, employee_address, account_id, step, step_at) VALUES ($1, $2, $3, 'reserved', $4)", [jobId, employee, accountId, now]);
        return { jobId, conversionId: jobId, accountId, employee, hub, renamed: null, step: 'reserved', accepted: [], rerun: false };
      }
      const { rows: updated } = await tx.query<{ accepted_message_ids: string[] }>(
        'UPDATE conversion SET accepted_message_ids = ARRAY(SELECT DISTINCT unnest(accepted_message_ids || $2::text[])) WHERE job_id = $1 RETURNING accepted_message_ids',
        [previous.conversionId, accepted],
      );
      return {
        jobId,
        conversionId: previous.conversionId,
        accountId,
        employee,
        hub,
        renamed: previous.renamed,
        step: previous.step,
        accepted: updated[0]!.accepted_message_ids,
        rerun: true,
      };
    });
  }

  // DSN-1/RZ-39: id phải có trong import_run_error của import_run của chuyển đổi này (conversion.import_run_id).
  private async requireListedErrors(conversionId: string, accepted: string[]): Promise<void> {
    const { rows } = await this.deps.pool.query<{ source_message_id: string }>(
      'SELECT e.source_message_id FROM import_run_error e JOIN conversion c ON c.import_run_id = e.run_id WHERE c.job_id = $1',
      [conversionId],
    );
    const listed = new Set(rows.map((row) => row.source_message_id));
    if (accepted.some((id) => !listed.has(id))) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  }

  // Lần chuyển đổi chưa xong (chưa tới `caught_up`, chưa xóa) của địa chỉ này.
  private async previousAttempt(employee: string): Promise<PreviousAttempt | undefined> {
    const { rows } = await this.deps.pool.query<{ job_id: string; account_id: string; hub_id: string; renamed_address: string | null; step: ConversionStepName | null; accepted_message_ids: string[] }>(
      `SELECT c.job_id, a.id AS account_id, a.hub_id, c.renamed_address, c.step, c.accepted_message_ids
       FROM conversion c JOIN account a ON a.id = c.account_id
       WHERE lower(c.employee_address) = $1 AND a.role = 'alias' AND c.deleted_at IS NULL AND c.step IS DISTINCT FROM 'caught_up'
       ORDER BY c.renamed_address IS NULL, c.step_at DESC NULLS LAST LIMIT 1`,
      [employee],
    );
    const row = rows[0];
    if (row === undefined) return undefined;
    return { conversionId: row.job_id, accountId: row.account_id, hubId: row.hub_id, renamed: row.renamed_address, step: row.step, accepted: row.accepted_message_ids };
  }

  private async reserveNew(employee: string, hubId: string, displayName: string, passwordHash: string): Promise<string> {
    try {
      const reservation = await this.deps.slots.reserve({
        address: employee,
        hubId,
        createAccount: async (tx, id) => {
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
             VALUES ($1, $2, 'alias', 'setup_incomplete', $3, 1, false, $4) RETURNING id`,
            [employee, displayName, passwordHash, id],
          );
          return rows[0]!.id;
        },
      });
      // DSN-1/RZ-39: chỗ giữ của chuyển đổi là kind `convert` (cùng nhóm "đang xử lý" với `create`, SPEC-2/AC-144).
      await this.deps.pool.query("UPDATE slot_reservation SET kind = 'convert' WHERE account_id = $1 AND kind = 'create'", [reservation.accountId]);
      return reservation.accountId;
    } catch (error) {
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === UNIQUE_VIOLATION) throw new AppError(ACCOUNT_ADDRESS_EXISTS, 409);
      throw error;
    }
  }

  private async run(conversion: Conversion): Promise<void> {
    let outcome: { result: 'done' | 'error'; error?: string; uncopied?: string[] };
    try {
      outcome = await this.convert(conversion);
    } catch (error) {
      const failure = error instanceof StepFailure ? error : undefined;
      const cause = failure?.cause ?? error;
      const uncopied = cause instanceof ItemFailure ? cause.uncopied : [];
      const message = describe(cause);
      outcome = { result: 'error', error: failure === undefined ? message : `${failure.step}: ${message}`, uncopied };
      // DSN-1/RZ-39: admin_job_item nêu bước, conversion.step_error, sự cố DM-46 khóa theo (account, convert:<bước>), một cảnh báo mỗi sự cố.
      await this.deps.pool.query('UPDATE conversion SET step_error = $2 WHERE job_id = $1', [conversion.conversionId, message]);
      if (failure !== undefined) await this.openIncident(conversion, failure.step, message, uncopied);
    }
    await this.deps.pool.query('UPDATE admin_job_item SET result = $3, error = $4, uncopied = $5 WHERE job_id = $1 AND account_id = $2', [
      conversion.jobId,
      conversion.accountId,
      outcome.result,
      outcome.error ?? null,
      outcome.uncopied ?? [],
    ]);
    await this.deps.pool.query("UPDATE admin_job SET status = 'done', finished_at = now() WHERE id = $1", [conversion.jobId]);
  }

  // SPEC-2/R-18, SPEC-2/AC-158, AC-160, AC-161: một cảnh báo vận hành mỗi sự cố mở (DSN-1/DM-46); còn phần chưa chép thì liệt kê từng phần.
  private async openIncident(conversion: Conversion, step: ConversionStepName, message: string, uncopied: string[]): Promise<void> {
    const { rowCount } = await this.deps.pool.query(
      `INSERT INTO alert_incident (subject_kind, subject, check_name, started_at) VALUES ('account', $1, $2, $3)
       ON CONFLICT (subject_kind, subject, check_name) WHERE resolved_at IS NULL DO NOTHING`,
      [conversion.accountId, `convert:${step}`, new Date(this.clock.now())],
    );
    if ((rowCount ?? 0) === 0) return;
    await this.deps.alerts?.send(
      uncopied.length > 0
        ? {
            subject: `Chuyển hộp thư thành alias: ${conversion.employee} còn phần chưa chép`,
            text: `${conversion.employee} sang ${conversion.hub.address}, chưa chép: ${uncopied.join(', ')}`,
          }
        : {
            subject: `Chuyển hộp thư thành alias: ${conversion.employee} dừng ở bước ${step}`,
            text: `${conversion.employee} sang ${conversion.hub.address}: ${message}`,
          },
    );
  }

  // DSN-1/RZ-39 theo thứ tự; chạy lại đi tiếp từ bước sau conversion.step.
  private async convert(conversion: Conversion): Promise<{ result: 'done' }> {
    const { employee, hub } = conversion;
    // SPEC-2/R-18, SPEC-2/AC-156, AC-165: chép từ hộp thư nhân viên khi địa chỉ còn nhận thư; thư lỗi đã được xác nhận bỏ không chặn bước.
    await this.step(conversion, 'copied', async () => {
      await this.copyUntilClean(conversion, employee);
      // SPEC-2/R-18, DSN-1/RZ-39: MVP không chép lịch và file, ghi ngay ở bước `copied`.
      if (this.deps.copy === NO_CALENDAR_FILE_COPY) await this.deps.pool.query('UPDATE conversion SET calendar_files_not_copied = true WHERE job_id = $1', [conversion.conversionId]);
    });
    // SPEC-2/R-18, SPEC-3/AC-83: thư thử 1 tới hộp thư nhân viên.
    await this.step(conversion, 'probe1', () => this.probe(conversion, 1, { flow: GOOGLE_FLOW.conversion, mailbox: employee }));
    await this.step(conversion, 'renamed', async () => {
      // SPEC-2/R-18, SPEC-2/AC-157: tên chốt một lần lúc bắt đầu đổi tên, ghi vào conversion; thử lại dùng đúng tên đã ghi.
      conversion.renamed ??= await this.chooseRenamed(employee);
      await this.deps.pool.query('UPDATE conversion SET renamed_address = $2 WHERE job_id = $1', [conversion.conversionId, conversion.renamed]);
      if (!(await this.isPrimary(conversion.renamed))) await this.rename(employee, conversion.renamed);
      const renamedAt = new Date(this.clock.now());
      await this.deps.pool.query('UPDATE conversion SET renamed_at = $2, wait_started_at = $2 WHERE job_id = $1', [conversion.conversionId, renamedAt]);
    });
    const renamed = conversion.renamed!;
    // SPEC-2/R-18, SPEC-3/AC-83: thư thử 2 tới tài khoản đã đổi tên (Google còn trỏ địa chỉ về đó).
    await this.step(conversion, 'probe2', () => this.probe(conversion, 2, { flow: GOOGLE_FLOW.conversion, mailbox: renamed }));
    // SPEC-2/R-18, SPEC-2/AC-84, AC-160..163: gỡ alias Google tự thêm cho tới khi không còn liệt kê, trong 10 phút từ wait_started_at.
    await this.step(conversion, 'released', async () => {
      let waitStartedAt: number;
      if (conversion.rerun) {
        waitStartedAt = this.clock.now();
        await this.deps.pool.query('UPDATE conversion SET wait_started_at = $2 WHERE job_id = $1', [conversion.conversionId, new Date(waitStartedAt)]);
      } else {
        const { rows } = await this.deps.pool.query<{ wait_started_at: Date }>('SELECT wait_started_at FROM conversion WHERE job_id = $1', [conversion.conversionId]);
        waitStartedAt = rows[0]!.wait_started_at.getTime();
      }
      await this.removeAutoAlias(renamed, employee, waitStartedAt);
    });
    await this.step(conversion, 'attached', async () => {
      const ctx: ProvisioningStepContext = { flow, address: employee, hubAddress: hub.address, clock: this.clock };
      await this.provision(this.deps.group, ctx);
      await this.provision(this.deps.sendAs, ctx);
      // SPEC-2/R-18, R-07, SPEC-2/AC-85: hai kiểm ready; chỉ khi đạt account mới enabled (gửi được).
      const ready = await this.deps.ready.check({ accountId: conversion.accountId, ...ctx });
      if (!ready.ready) throw new ItemFailure(ready.failure?.message ?? `Bước "${ready.failedStep ?? 'probe'}" chưa đạt`);
      // DSN-1/RZ-25 bước 5 (a): ready thì tải Google đã gồm alias, nhả chỗ `convert`; DSN-1/RZ-39: ghi hub_holds, hub_holds_at.
      await withTransaction(this.deps.pool, async (tx) => {
        await this.deps.slots.releaseOnCompletion(tx, conversion.accountId);
        const holdsAt = new Date(this.clock.now());
        await tx.query('UPDATE conversion SET hub_holds = true, hub_holds_at = $2 WHERE job_id = $1', [conversion.conversionId, holdsAt]);
        // DSN-1/RZ-39: import_run.cutover_at cùng thời điểm hub giữ địa chỉ.
        await tx.query('UPDATE import_run SET cutover_at = $2 WHERE id = (SELECT import_run_id FROM conversion WHERE job_id = $1)', [conversion.conversionId, holdsAt]);
      });
    });
    // SPEC-2/R-18, SPEC-3/AC-83: thư thử 3 tới hub, riêng với probe của kiểm ready.
    await this.step(conversion, 'probe3', () => this.probe(conversion, 3, { flow, mailbox: hub.address }));
    // SPEC-2/R-18, SPEC-2/AC-159: chép bù từ tài khoản đã đổi tên sau khi hub giữ địa chỉ; sạch thì bản sao đã kiểm.
    await this.step(conversion, 'caught_up', async () => {
      await this.copyUntilClean(conversion, renamed);
      await this.deps.pool.query('UPDATE conversion SET copy_verified = true WHERE job_id = $1', [conversion.conversionId]);
    });
    return { result: 'done' };
  }

  // DSN-1/RZ-39: bước đã xong (theo conversion.step) thì bỏ qua; xong thì ghi tên bước, step_at và đóng sự cố của bước đó (DSN-1/DM-46).
  private async step(conversion: Conversion, name: ConversionStepName, work: () => Promise<void>): Promise<void> {
    if (stepIndex(conversion.step) >= stepIndex(name)) return;
    try {
      await work();
    } catch (error) {
      throw new StepFailure(name, error);
    }
    const now = new Date(this.clock.now());
    await this.deps.pool.query('UPDATE conversion SET step = $2, step_at = $3, step_error = NULL WHERE job_id = $1', [conversion.conversionId, name, now]);
    await this.deps.pool.query("UPDATE alert_incident SET resolved_at = $3 WHERE subject_kind = 'account' AND subject = $1 AND check_name = $2 AND resolved_at IS NULL", [
      conversion.accountId,
      `convert:${name}`,
      now,
    ]);
    conversion.step = name;
  }

  // SPEC-2/R-18, SPEC-2/AC-158, AC-165: lặp tới khi không còn phần chưa chép, tối đa 5 lượt hoặc 60 phút; quá thì dừng, liệt kê phần chưa chép.
  // Thư lỗi có id trong accepted_message_ids tính là đã xử lý (DSN-1/RZ-39); thư lỗi khác vẫn làm bước chưa đạt.
  private async copyUntilClean(conversion: Conversion, source: string): Promise<void> {
    const startedAt = this.clock.now();
    const accepted = new Set(conversion.accepted.map((id) => `${MAIL_PREFIX}${id}`));
    const { rows } = await this.deps.pool.query<{ import_run_id: string | null }>('SELECT import_run_id FROM conversion WHERE job_id = $1', [conversion.conversionId]);
    let runId = rows[0]?.import_run_id ?? null;
    let remaining: string[] = [];
    for (let pass = 1; pass <= COPY_MAX_PASSES; pass += 1) {
      // SPEC-3/R-27, DSN-1/RZ-71: mail qua ImportCopyService (kiểm trùng, lùi khi bị giới hạn), cùng import_run qua mọi lượt và lần chạy lại.
      const mail = await this.deps.mailCopy.copyForConversion({ runId, source, targetAliasId: conversion.accountId });
      if (runId === null) {
        runId = mail.runId;
        await this.deps.pool.query('UPDATE conversion SET import_run_id = $2 WHERE job_id = $1', [conversion.conversionId, runId]);
      }
      const result: CopyResult = await this.deps.copy.copy({ accountId: conversion.accountId, address: conversion.employee, fromHubAddress: source, toHubAddress: conversion.hub.address });
      remaining = [...mail.errorIds.map((id) => `${MAIL_PREFIX}${id}`), ...result.uncopied].filter((item) => !accepted.has(item));
      if (remaining.length === 0) return;
      if (this.clock.now() - startedAt >= COPY_MAX_MS) break;
    }
    throw new ItemFailure(CONVERT_COPY_INCOMPLETE_CODE, remaining);
  }

  // SPEC-2/R-18, DSN-1/RZ-39: thư thử gửi từ hộp thư kiểm tra với header X-Mail-Alias-Probe, gửi lại mỗi phút cho tới khi thấy ở hộp thư đang giữ
  // địa chỉ; đạt khi thấy trong 5 phút từ lần gửi đầu (đúng 5 phút 0 giây vẫn tính, SPEC-2/AC-164), quá thì dừng (SPEC-2/AC-161).
  private async probe(conversion: Conversion, number: 1 | 2 | 3, holder: GmailMailboxRef): Promise<void> {
    const { mail, mailbox } = this.deps.probes;
    const tag = `${conversion.jobId}:${number}`;
    const firstSentAt = this.clock.now();
    const deadline = firstSentAt + PROBE_LIMIT_MS;
    const sent: string[] = [];
    let nextSendAt = firstSentAt;
    for (;;) {
      if (this.clock.now() >= nextSendAt && this.clock.now() < deadline) {
        const messageId = `probe-${randomUUID()}@${mailbox.slice(mailbox.lastIndexOf('@') + 1)}`;
        const raw = [`From: ${mailbox}`, `To: ${conversion.employee}`, `Subject: Thu thu chuyen doi ${number}`, `Message-ID: <${messageId}>`, `${PROBE_HEADER}: ${tag}`, 'Content-Type: text/plain; charset=UTF-8'];
        try {
          await mail.sendMessage({ flow: GOOGLE_FLOW.probe, mailbox }, `${raw.join('\r\n')}\r\n\r\nThu thu chuyen doi`);
          sent.push(messageId);
        } catch (error) {
          // Gửi lỗi thì gửi lại ở phút sau.
          if (!(error instanceof GmailApiError)) throw error;
        }
        nextSendAt += PROBE_RESEND_MS;
      }
      if (await this.probeArrived(holder, sent, tag)) return;
      const remaining = deadline - this.clock.now();
      if (remaining <= 0) throw new ItemFailure(`${CONVERT_PROBE_NOT_ARRIVED_CODE}: Thư thử ${number} không tới ${holder.mailbox} trong 5 phút`);
      await this.clock.sleep(Math.min(PROBE_POLL_MS, remaining, Math.max(nextSendAt - this.clock.now(), 1)));
    }
  }

  // DSN-1/RZ-39: thấy thì xóa hẳn mọi bản đã tới (messages.delete), để thư thử không bị chép bù hay tính là thư thật tới alias.
  private async probeArrived(holder: GmailMailboxRef, messageIds: string[], tag: string): Promise<boolean> {
    const { mail } = this.deps.probes;
    const arrived: string[] = [];
    for (const messageId of messageIds) {
      let refs;
      try {
        refs = (await mail.listMessages(holder, { q: `rfc822msgid:${messageId}` })).messages;
      } catch (error) {
        if (error instanceof GmailApiError && error.status === 404) return false;
        throw error;
      }
      for (const ref of refs) {
        const found = await mail.getMessageMetadata(holder, ref.id, [PROBE_HEADER]);
        if (found.payload?.headers?.some((header) => header.name.toLowerCase() === PROBE_HEADER.toLowerCase() && header.value.trim() === tag)) arrived.push(ref.id);
      }
    }
    for (const id of arrived) await mail.deleteMessage(holder, id);
    return arrived.length > 0;
  }

  private async isPrimary(address: string): Promise<boolean> {
    try {
      return normalize((await this.deps.directory.getUser(flow, address)).primaryEmail) === normalize(address);
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return false;
      throw error;
    }
  }

  // users.update đổi primaryEmail (lỗi tạm thời thì thử lại với back-off trong 10 phút), rồi đọc lại tới khi tên mới là địa chỉ chính.
  private async rename(employee: string, renamed: string): Promise<void> {
    const firstCallAt = this.clock.now();
    let failure: unknown;
    await retryWithBackoff(
      async () => {
        try {
          await this.deps.directory.updateUserPrimaryEmail(flow, employee, renamed);
          failure = undefined;
          return false;
        } catch (error) {
          const status = googleErrorInfo(error)?.status;
          if (status === undefined || (status < 500 && status !== 429)) throw error;
          failure = error;
          return true;
        }
      },
      firstCallAt,
      { clock: this.clock },
    );
    if (failure !== undefined) throw new ItemFailure(toStepFailure('rename', failure).message);
    try {
      await confirmWithReadBack({ name: 'rename', read: () => this.isPrimary(renamed) }, firstCallAt, { clock: this.clock });
    } catch (error) {
      throw new ItemFailure(toStepFailure('rename', error).message);
    }
  }

  // SPEC-2/R-18: đọc Google trước (chạy lại thấy đã mất thì đi tiếp ngay), gỡ và đọc lại tới khi mất; dừng khi quá 10 phút từ wait_started_at.
  private async removeAutoAlias(renamed: string, employee: string, waitStartedAt: number): Promise<void> {
    let listed = true;
    await retryWithBackoff(
      async () => {
        listed = (await this.deps.directory.listUserAliases(flow, renamed)).some((entry) => normalize(entry.alias) === employee);
        if (!listed) return false;
        try {
          await this.deps.directory.deleteUserAlias(flow, renamed, employee);
        } catch (error) {
          if (!(error instanceof GoogleNotFoundError)) throw error;
        }
        return true;
      },
      waitStartedAt,
      { clock: this.clock },
    );
    if (listed) throw new ItemFailure(CONVERT_AUTO_ALIAS_REMAINS_CODE);
  }

  private async provision(step: ProvisioningStep, ctx: ProvisioningStepContext): Promise<void> {
    const result = await step.run(ctx);
    if (result.status === 'failed') throw new ItemFailure(result.failure.message);
  }
}

const stepIndex = (step: ConversionStepName | null): number => (step === null ? -1 : CONVERSION_STEPS.indexOf(step));

function plannedSteps(employee: string, renamed: string, hubAddress: string): ConversionStep[] {
  return [
    { step: 'copy', from: employee, to: hubAddress, items: COPY_ITEMS },
    { step: 'rename', from: employee, to: renamed },
    { step: 'remove_auto_alias', from: renamed, address: employee },
    { step: 'add_to_hub', address: employee, hub: hubAddress },
    { step: 'ready_checks', address: employee },
    { step: 'catch_up_copy', from: renamed, to: hubAddress, items: COPY_ITEMS },
  ];
}

function parseInput(body: unknown): ConvertInput {
  const value = body as { employee_address?: unknown; target_hub_id?: unknown } | undefined;
  const address = value?.employee_address;
  const hubId = value?.target_hub_id;
  if (typeof address !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(address.trim()) || typeof hubId !== 'string' || hubId === '') throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return { employeeAddress: normalize(address), targetHubId: hubId };
}

// DSN-1/API-50: accepted_message_ids tùy chọn, mảng chuỗi.
function parseAccepted(body: unknown): string[] {
  const value = (body as { accepted_message_ids?: unknown } | undefined)?.accepted_message_ids;
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || id === '')) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return [...new Set(value as string[])];
}

function parseAccountFields(body: unknown, requirePassword: boolean): { displayName: string; password: string } {
  const value = body as { display_name?: unknown; password?: unknown } | undefined;
  const displayName = typeof value?.display_name === 'string' ? value.display_name.trim() : '';
  const password = typeof value?.password === 'string' ? value.password : '';
  if (displayName === '') throw new AppError(ErrorCode.BAD_REQUEST, 400);
  // DSN-1/API-50: chạy lại không bắt buộc password (dùng tài khoản alias đã giữ chỗ).
  if (!requirePassword) return { displayName, password };
  // SPEC-2/R-02, SPEC-1/R-04: chuyển đổi tạo tài khoản alias nên mật khẩu qua cùng chính sách; 400 nêu từng luật, trước mọi ghi và mọi lời gọi Google.
  const violations = validatePasswordPolicy(password);
  if (violations.length > 0) throw invalidAccountInput({ password: violations });
  return { displayName, password };
}

function describe(error: unknown): string {
  if (error instanceof ItemFailure) return error.message;
  if (error instanceof AppError) return error.code;
  const info = googleErrorInfo(error);
  return info === undefined ? 'INTERNAL_ERROR' : `Google ${info.status} (${info.reason})`;
}
