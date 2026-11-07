import type { Pool } from 'pg';
import type { AlertSender } from '../../alerts/alert-sender';
import type { PasswordHasher } from '../../auth/password-hasher';
import { validatePasswordPolicy } from '../../auth/password-policy';
import { invalidAccountInput } from '../../accounts/create-account.validator';
import { ACCOUNT_ADDRESS_EXISTS } from '../../accounts/admin-login.service';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { withTransaction } from '../../db/transaction';
import type { DirectoryClient } from '../../google/directory.client';
import { GoogleNotFoundError } from '../../google/google-errors';
import { GOOGLE_FLOW } from '../../google/google-flow';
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

// SPEC-2/R-18, DSN-1/RZ-39: tối đa 5 lượt chép hoặc 60 phút.
export const COPY_MAX_PASSES = 5;
export const COPY_MAX_MS = 60 * 60_000;
const COPY_ITEMS = ['mail', 'calendar', 'files'];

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
  // Nguồn chép là hộp thư nhân viên (lượt đầu) rồi tài khoản đã đổi tên (chép bù): `fromHubAddress` mang địa chỉ hộp thư nguồn.
  copy: CopyPort;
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
  jobId: string;
  accountId: string;
  employee: string;
  hub: HubRow;
  renamed: string | null;
}

class ItemFailure extends Error {
  constructor(
    message: string,
    readonly uncopied: string[] = [],
  ) {
    super(message);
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
  async start(body: unknown): Promise<string> {
    const input = parseInput(body);
    const { displayName, password } = parseAccountFields(body);
    const hub = await this.usableHub(input.targetHubId);
    return new Promise<string>((resolve, reject) => {
      this.deps.addressLock
        .run(input.employeeAddress, async () => {
          await this.requireEmployee(input.employeeAddress);
          const conversion = await this.prepare(input.employeeAddress, hub, displayName, password);
          resolve(conversion.jobId);
          await this.run(conversion);
        })
        .catch(reject);
    });
  }

  // DSN-1/API-51, SPEC-2/R-18: bước riêng, chỉ khi hub giữ địa chỉ và bản sao đã kiểm, và có xác nhận cảnh báo file.
  async deleteOldAccount(jobId: string, body: unknown): Promise<void> {
    const row = await this.findConversion(jobId);
    if (row === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const confirmed = (body as { confirm_file_ownership_warning?: unknown } | undefined)?.confirm_file_ownership_warning === true;
    // SPEC-2/AC-87: không có xác nhận thì không xóa; thân lỗi mang nội dung hộp thoại để web hiện.
    if (!confirmed) {
      const confirmText = `Xóa tài khoản ${row.renamed_address ?? row.employee_address} (trước đây là ${row.employee_address})? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.`;
      throw new AppError(ErrorCode.BAD_REQUEST, 400, { confirm_text: confirmText, confirm_button: 'Xóa' });
    }
    await this.deps.addressLock.run(row.employee_address, async () => {
      const current = (await this.findConversion(jobId))!;
      if (current.deleted_at !== null) return;
      // SPEC-2/AC-55, SPEC-2/AC-159: hub chưa giữ địa chỉ hoặc lần chép bù còn phần chưa chép thì từ chối, tài khoản cũ còn nguyên.
      if (!current.hub_holds || !current.copy_verified || current.renamed_address === null) throw new AppError(CONVERT_OLD_ACCOUNT_NOT_SAFE_CODE, 409);
      try {
        await this.deps.directory.deleteUser(flow, current.renamed_address);
      } catch (error) {
        if (!(error instanceof GoogleNotFoundError)) throw error;
      }
      await this.deps.pool.query('UPDATE conversion SET deleted_at = now() WHERE job_id = $1', [jobId]);
    });
  }

  private async findConversion(jobId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) return undefined;
    const { rows } = await this.deps.pool.query<{ employee_address: string; renamed_address: string | null; hub_holds: boolean; copy_verified: boolean; deleted_at: Date | null }>(
      'SELECT employee_address, renamed_address, hub_holds, copy_verified, deleted_at FROM conversion WHERE job_id = $1',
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

  // Giữ chỗ kind `convert` (DSN-1/RZ-25, RZ-39) với account alias setup_incomplete, rồi ghi job và dòng conversion.
  // Chạy lại sau lần trước dừng (SPEC-2/R-18: admin chạy lại được): dùng lại account setup_incomplete và tên đã chốt của lần trước.
  private async prepare(employee: string, hub: HubRow, displayName: string, password: string): Promise<Conversion> {
    const previous = await this.previousAttempt(employee);
    let accountId: string;
    if (previous === undefined) {
      accountId = await this.reserveNew(employee, hub.id, displayName, await this.deps.hasher.hash(password));
    } else {
      accountId = previous.accountId;
      if (previous.hubId !== hub.id) await this.deps.pool.query("DELETE FROM slot_reservation WHERE account_id = $1 AND kind = 'convert'", [accountId]);
      await this.deps.slots.reserveExisting({ accountId, address: employee, hubId: hub.id, kind: 'convert' });
      await this.deps.pool.query('UPDATE account SET hub_id = $2 WHERE id = $1', [accountId, hub.id]);
    }
    const renamed = previous?.renamed ?? null;
    const jobId = await withTransaction(this.deps.pool, async (tx) => {
      const { rows } = await tx.query<{ id: string }>("INSERT INTO admin_job (kind, target_hub_id) VALUES ('convert', $1) RETURNING id", [hub.id]);
      const id = rows[0]!.id;
      await tx.query('INSERT INTO admin_job_item (job_id, position, account_id) VALUES ($1, 0, $2)', [id, accountId]);
      await tx.query('INSERT INTO conversion (job_id, employee_address, renamed_address, account_id) VALUES ($1, $2, $3, $4)', [id, employee, renamed, accountId]);
      return id;
    });
    return { jobId, accountId, employee, hub, renamed };
  }

  private async previousAttempt(employee: string): Promise<{ accountId: string; hubId: string; renamed: string | null } | undefined> {
    const { rows } = await this.deps.pool.query<{ id: string; hub_id: string; renamed_address: string | null }>(
      `SELECT a.id, a.hub_id, c.renamed_address FROM account a JOIN conversion c ON c.account_id = a.id
       WHERE lower(a.address) = $1 AND a.role = 'alias' AND a.state = 'setup_incomplete'
       ORDER BY c.renamed_address IS NULL LIMIT 1`,
      [employee],
    );
    const row = rows[0];
    return row === undefined ? undefined : { accountId: row.id, hubId: row.hub_id, renamed: row.renamed_address };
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
      outcome = { result: 'error', error: describe(error), uncopied: error instanceof ItemFailure ? error.uncopied : [] };
      // SPEC-2/R-18, SPEC-2/AC-158: còn phần chưa chép thì cảnh báo vận hành liệt kê từng phần.
      if (error instanceof ItemFailure && error.uncopied.length > 0) {
        await this.deps.alerts?.send({
          subject: `Chuyển hộp thư thành alias: ${conversion.employee} còn phần chưa chép`,
          text: `${conversion.employee} sang ${conversion.hub.address}, chưa chép: ${error.uncopied.join(', ')}`,
        });
      }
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

  // DSN-1/RZ-39 theo thứ tự.
  private async convert(conversion: Conversion): Promise<{ result: 'done' }> {
    const { employee, hub } = conversion;
    const alreadyRenamed = conversion.renamed !== null && (await this.isPrimary(conversion.renamed));
    if (!alreadyRenamed) {
      // SPEC-2/R-18, SPEC-2/AC-156: chép từ hộp thư nhân viên khi địa chỉ còn nhận thư; chỉ khi không còn phần chưa chép mới giải phóng địa chỉ.
      await this.copyUntilClean(conversion, employee);
      // SPEC-2/R-18, SPEC-2/AC-157: tên chốt một lần lúc bắt đầu đổi tên, ghi vào conversion; thử lại dùng đúng tên đã ghi.
      conversion.renamed ??= await this.chooseRenamed(employee);
      await this.deps.pool.query('UPDATE conversion SET renamed_address = $2 WHERE job_id = $1', [conversion.jobId, conversion.renamed]);
      await this.rename(employee, conversion.renamed);
    }
    const renamed = conversion.renamed!;
    // SPEC-2/R-18, SPEC-2/AC-84: gỡ alias Google tự thêm cho tới khi không còn liệt kê, rồi mới gắn vào hub.
    await this.removeAutoAlias(renamed, employee);
    const ctx: ProvisioningStepContext = { flow, address: employee, hubAddress: hub.address, clock: this.clock };
    await this.step(this.deps.group, ctx);
    await this.step(this.deps.sendAs, ctx);
    // SPEC-2/R-18, R-07, SPEC-2/AC-85: hai kiểm ready; chỉ khi đạt account mới enabled (gửi được).
    const ready = await this.deps.ready.check({ accountId: conversion.accountId, ...ctx });
    if (!ready.ready) throw new ItemFailure(ready.failure?.message ?? `Bước "${ready.failedStep ?? 'probe'}" chưa đạt`);
    // DSN-1/RZ-25 bước 5 (a): ready thì tải Google đã gồm alias, nhả chỗ `convert`; DSN-1/RZ-39: ghi hub_holds.
    await withTransaction(this.deps.pool, async (tx) => {
      await this.deps.slots.releaseOnCompletion(tx, conversion.accountId);
      await tx.query('UPDATE conversion SET hub_holds = true WHERE job_id = $1', [conversion.jobId]);
    });
    // SPEC-2/R-18, SPEC-2/AC-159: chép bù từ tài khoản đã đổi tên sau khi hub giữ địa chỉ; sạch thì bản sao đã kiểm.
    await this.copyUntilClean(conversion, renamed);
    await this.deps.pool.query('UPDATE conversion SET copy_verified = true WHERE job_id = $1', [conversion.jobId]);
    return { result: 'done' };
  }

  // SPEC-2/R-18, SPEC-2/AC-158: lặp tới khi không còn phần chưa chép, tối đa 5 lượt hoặc 60 phút; quá thì dừng, liệt kê phần chưa chép.
  private async copyUntilClean(conversion: Conversion, source: string): Promise<void> {
    const startedAt = this.clock.now();
    let result: CopyResult = { uncopied: [] };
    for (let pass = 1; pass <= COPY_MAX_PASSES; pass += 1) {
      result = await this.deps.copy.copy({ accountId: conversion.accountId, address: conversion.employee, fromHubAddress: source, toHubAddress: conversion.hub.address });
      if (result.uncopied.length === 0) return;
      if (this.clock.now() - startedAt >= COPY_MAX_MS) break;
    }
    throw new ItemFailure(CONVERT_COPY_INCOMPLETE_CODE, result.uncopied);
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

  private async removeAutoAlias(renamed: string, employee: string): Promise<void> {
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
      this.clock.now(),
      { clock: this.clock },
    );
    if (listed) throw new ItemFailure(CONVERT_AUTO_ALIAS_REMAINS_CODE);
  }

  private async step(step: ProvisioningStep, ctx: ProvisioningStepContext): Promise<void> {
    const result = await step.run(ctx);
    if (result.status === 'failed') throw new ItemFailure(result.failure.message);
  }
}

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

function parseAccountFields(body: unknown): { displayName: string; password: string } {
  const value = body as { display_name?: unknown; password?: unknown } | undefined;
  const displayName = typeof value?.display_name === 'string' ? value.display_name.trim() : '';
  const password = typeof value?.password === 'string' ? value.password : '';
  if (displayName === '') throw new AppError(ErrorCode.BAD_REQUEST, 400);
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
