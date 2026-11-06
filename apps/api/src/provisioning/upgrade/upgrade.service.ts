import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import type { DirectoryClient } from '../../google/directory.client';
import type { GmailMailClient } from '../../google/gmail-mail.client';
import { GoogleNotFoundError } from '../../google/google-errors';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { confirmWithReadBack, googleErrorInfo, retryWithBackoff, systemClock, type ReadBackClock } from '../../google/read-back';
import type { AdminJobRepository, ItemOutcome } from '../admin-job.repository';
import type { AddressLock } from '../address-lock';
import { addOnTargetHub } from '../move/move-runner';
import { toStepFailure } from '../step-executor';
import type { ProvisioningStep, ProvisioningStepContext, StepFailure } from '../steps/group.step';

// SPEC-2/R-20: lệnh có địa chỉ không phải plain alias trên hub của nó, cũng chưa là group (409, trước khi ghi gì).
export const UPGRADE_NOT_PLAIN_ALIAS_CODE = 'UPGRADE_NOT_PLAIN_ALIAS';
// SPEC-2/R-20: rollback địa chỉ chưa là group (không có gì để khôi phục).
export const UPGRADE_NOT_GROUP_CODE = 'UPGRADE_NOT_GROUP';
// SPEC-2/R-20: danh sách thư của địa chỉ sau khi nâng cấp khác trước.
export const UPGRADE_MAIL_LIST_CHANGED_CODE = 'UPGRADE_MAIL_LIST_CHANGED';

// upgrade: plain alias sẽ nâng cấp; already_group: đã là group, bỏ qua; skipped_admin: login admin, bỏ qua; not_plain_alias: không nâng cấp được.
export type UpgradeAction = 'upgrade' | 'already_group' | 'skipped_admin' | 'not_plain_alias';

export interface UpgradePlanItem {
  address: string;
  action: UpgradeAction;
}

export interface UpgradeServiceDeps {
  pool: Pool;
  addressLock: Pick<AddressLock, 'run'>;
  directory: Pick<DirectoryClient, 'getGroup' | 'deleteGroup' | 'getUser' | 'listUserAliases' | 'deleteUserAlias' | 'insertUserAlias'>;
  mail: Pick<GmailMailClient, 'listMessages' | 'batchGetMetadata'>;
  // Bước `group` (DSN-1/RZ-26), `send_as` và thư thử tới (SPEC-2/R-07: hộp thư kiểm tra nằm ngoài group).
  group: ProvisioningStep;
  sendAs: ProvisioningStep;
  inbound: ProvisioningStep;
  jobs: Pick<AdminJobRepository, 'setItem' | 'finish'>;
  clock?: ReadBackClock;
}

interface AccountRow {
  id: string;
  address: string;
  role: string;
  hub_id: string | null;
  hub_address: string | null;
}

type AliasRow = AccountRow & { hub_id: string; hub_address: string };

class ItemFailure extends Error {}

const normalize = (address: string): string => address.trim().toLowerCase();
const flow = GOOGLE_FLOW.hub;

// DSN-1/API-53..55, DSN-1/RZ-41. Lớp không dùng decorator DI, như MoveRunner: module dựng bằng factory.
export class UpgradeService {
  private readonly clock: ReadBackClock;

  constructor(private readonly deps: UpgradeServiceDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  // DSN-1/API-53: chạy thử, chỉ đọc. SPEC-2/R-20: login admin bị bỏ qua.
  async preview(body: unknown): Promise<{ items: UpgradePlanItem[] }> {
    return { items: (await this.plan(body)).map(({ address, action }) => ({ address, action })) };
  }

  // DSN-1/API-54: kiểm như chạy thử, rồi tạo job và chạy nền; trả job id.
  async start(body: unknown): Promise<string> {
    const plan = await this.plan(body);
    const blocked = plan.filter((item) => item.action === 'not_plain_alias').map((item) => item.address);
    if (blocked.length > 0) throw new AppError(UPGRADE_NOT_PLAIN_ALIAS_CODE, 409, { addresses: blocked });
    // SPEC-2/R-20, DSN-1/RZ-41: login admin không vào job.
    const ids = plan.filter((item) => item.action !== 'skipped_admin').map((item) => item.account.id);
    const jobId = await this.createJob(ids);
    void this.run(jobId, ids);
    return jobId;
  }

  // DSN-1/API-55, DSN-1/RZ-41: rollback xóa group và thêm lại plain alias vào hub; send-as giữ nguyên.
  async rollback(address: string): Promise<void> {
    const account = await this.findAlias(normalize(address));
    if (account === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    await this.deps.addressLock.run(account.address, async () => {
      if (!(await this.isGroup(account.address))) throw new AppError(UPGRADE_NOT_GROUP_CODE, 409);
      try {
        await this.removeGroup(account.address);
        await this.addPlainAlias(account.address, account.hub_address);
      } catch (error) {
        throw new AppError(UPGRADE_NOT_GROUP_CODE, 409, { error: toStepFailure('rollback', error).message });
      }
    });
  }

  // SPEC-2/R-20: từng địa chỉ một; dừng ở địa chỉ đầu tiên không đạt, các địa chỉ sau giữ nguyên (pending).
  async run(jobId: string, accountIds: string[]): Promise<void> {
    try {
      for (const accountId of accountIds) {
        const outcome: ItemOutcome = await this.upgradeOne(accountId).catch((error: unknown) => ({ result: 'error' as const, error: describe(error) }));
        await this.deps.jobs.setItem(this.deps.pool, jobId, accountId, outcome);
        if (outcome.result === 'error') break;
      }
    } finally {
      await this.deps.jobs.finish(jobId);
    }
  }

  private async plan(body: unknown): Promise<(UpgradePlanItem & { account: AccountRow })[]> {
    const addresses = parseAddresses(body);
    const { rows } = await this.deps.pool.query<AccountRow>(
      'SELECT a.id, a.address, a.role, a.hub_id, h.address AS hub_address FROM account a LEFT JOIN hub h ON h.id = a.hub_id WHERE lower(a.address) = ANY($1::text[])',
      [addresses],
    );
    const byAddress = new Map(rows.map((row) => [normalize(row.address), row]));
    const items: (UpgradePlanItem & { account: AccountRow })[] = [];
    for (const address of addresses) {
      const account = byAddress.get(address);
      if (account === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
      // SPEC-2/R-20, DSN-1/RZ-41: bỏ account role='admin' không có hub_id (login admin).
      if (account.role === 'admin' && account.hub_id === null) {
        items.push({ address, action: 'skipped_admin', account });
        continue;
      }
      if (account.role !== 'alias' || account.hub_id === null || account.hub_address === null) throw new AppError(ErrorCode.NOT_FOUND, 404);
      items.push({ address, action: await this.classify(account as AliasRow), account });
    }
    return items;
  }

  private async classify(account: AliasRow): Promise<UpgradeAction> {
    if (await this.isGroup(account.address)) return 'already_group';
    return (await this.isPlainAlias(account.address, account.hub_address)) ? 'upgrade' : 'not_plain_alias';
  }

  private async createJob(accountIds: string[]): Promise<string> {
    const { rows } = await this.deps.pool.query<{ id: string }>("INSERT INTO admin_job (kind) VALUES ('upgrade') RETURNING id");
    const jobId = rows[0]!.id;
    await this.deps.pool.query(
      'INSERT INTO admin_job_item (job_id, position, account_id) SELECT $1, ord - 1, id FROM unnest($2::uuid[]) WITH ORDINALITY AS t(id, ord)',
      [jobId, accountIds],
    );
    return jobId;
  }

  private async findAlias(address: string, id?: string): Promise<AliasRow | undefined> {
    const { rows } = await this.deps.pool.query<AliasRow>(
      `SELECT a.id, a.address, a.role, a.hub_id, h.address AS hub_address FROM account a JOIN hub h ON h.id = a.hub_id
       WHERE a.role = 'alias' AND ${id === undefined ? 'lower(a.address) = $1' : 'a.id = $1'}`,
      [id ?? address],
    );
    return rows[0];
  }

  private async upgradeOne(accountId: string): Promise<ItemOutcome> {
    const first = await this.findAlias('', accountId);
    if (first === undefined) return { result: 'error', error: 'NOT_FOUND' };
    // DSN-1/RZ-25 bước 1: khóa theo địa chỉ suốt lần nâng cấp.
    return this.deps.addressLock.run(first.address, async () => {
      const account = await this.findAlias('', accountId);
      if (account === undefined) return { result: 'error', error: 'NOT_FOUND' };
      // SPEC-2/R-20: chạy lại bỏ qua địa chỉ đã là group.
      if (await this.isGroup(account.address)) return { result: 'done' };
      if (!(await this.isPlainAlias(account.address, account.hub_address))) return { result: 'error', error: UPGRADE_NOT_PLAIN_ALIAS_CODE };
      return this.upgradeLocked(account);
    });
  }

  private async upgradeLocked(account: AliasRow): Promise<ItemOutcome> {
    const hubRef = { flow, mailbox: account.hub_address };
    // SPEC-2/R-20, DSN-1/RZ-41: chụp danh sách thư của địa chỉ trước khi đổi gì.
    const before = await this.mailList(hubRef, account.address);
    const startedAt = this.clock.now();
    await this.removePlainAlias(account.address, account.hub_address);
    const ctx: ProvisioningStepContext = { flow, address: account.address, hubAddress: account.hub_address, clock: this.clock };
    // DSN-1/RZ-26, RZ-27: tạo group có hub là thành viên; xung đột vì Google chưa nhả alias của chính hub thì thử lại tới 10 phút.
    const added = await addOnTargetHub(this.deps.group, ctx, (failure) => this.heldByHubAlias(account.address, account.hub_address, failure));
    if (added.status === 'failed') throw new ItemFailure(added.failure.message);
    // SPEC-2/R-20, SPEC-2/N-02: thời gian địa chỉ không nhận thư, từ lệnh gỡ plain alias tới khi đọc lại thấy group.
    const downtimeMs = Math.round(this.clock.now() - startedAt);
    // SPEC-2/R-20: giữ send-as (bước send_as nhận send-as đã có trên hub).
    await this.step(this.deps.sendAs, ctx);
    // SPEC-2/R-20: danh sách thư giống hệt trước, rồi thư thử từ người ngoài group tới nơi (R-06: 10 phút), trước khi sang địa chỉ kế.
    const after = await this.mailList(hubRef, account.address);
    if (before.join(',') !== after.join(',')) throw new ItemFailure(UPGRADE_MAIL_LIST_CHANGED_CODE);
    await this.step(this.deps.inbound, ctx);
    return { result: 'done', downtimeMs };
  }

  // Id (đã sắp) các thư trên hộp thư hub có địa chỉ ở To, Cc hay Delivered-To.
  private async mailList(ref: { flow: typeof flow; mailbox: string }, address: string): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await this.deps.mail.listMessages(ref, { includeSpamTrash: true, maxResults: 500, ...(pageToken === undefined ? {} : { pageToken }) });
      ids.push(...page.messages.map((message) => message.id));
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    const wanted = normalize(address);
    const matched: string[] = [];
    for (const item of await this.deps.mail.batchGetMetadata(ref, ids, ['To', 'Cc', 'Delivered-To'])) {
      if ('error' in item) throw item.error;
      const headers = item.message.payload?.headers ?? [];
      if (headers.some((header) => header.value.toLowerCase().includes(wanted))) matched.push(item.id);
    }
    return matched.sort();
  }

  private async isGroup(address: string): Promise<boolean> {
    try {
      await this.deps.directory.getGroup(flow, address);
      return true;
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return false;
      throw error;
    }
  }

  private async isPlainAlias(address: string, hubAddress: string): Promise<boolean> {
    return (await this.deps.directory.listUserAliases(flow, hubAddress)).some((entry) => normalize(entry.alias) === normalize(address));
  }

  // Gỡ plain alias khỏi user hub; xong khi đọc lại không còn. 404 khi gỡ: đã gỡ ở lần chạy trước.
  private async removePlainAlias(address: string, hubAddress: string): Promise<void> {
    try {
      await confirmWithReadBack(
        {
          name: 'remove_plain_alias',
          write: async () => {
            try {
              await this.deps.directory.deleteUserAlias(flow, hubAddress, address);
            } catch (error) {
              if (!(error instanceof GoogleNotFoundError)) throw error;
            }
          },
          read: async () => !(await this.isPlainAlias(address, hubAddress)),
        },
        this.clock.now(),
        { clock: this.clock },
      );
    } catch (error) {
      throw new ItemFailure(toStepFailure('remove_plain_alias', error).message);
    }
  }

  // Bên giữ sau xung đột là alias của chính hub (Google chưa nhả) hoặc không tra ra bên giữ.
  private async heldByHubAlias(address: string, hubAddress: string, failure: StepFailure): Promise<boolean> {
    if (failure.holder === undefined) return true;
    if (failure.holder !== 'workspace_user_alias') return false;
    try {
      return normalize((await this.deps.directory.getUser(flow, address)).primaryEmail) === normalize(hubAddress);
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return true;
      throw error;
    }
  }

  private async removeGroup(address: string): Promise<void> {
    await confirmWithReadBack(
      {
        name: 'remove_group',
        write: async () => {
          try {
            await this.deps.directory.deleteGroup(flow, address);
          } catch (error) {
            if (!(error instanceof GoogleNotFoundError)) throw error;
          }
        },
        read: async () => !(await this.isGroup(address)),
      },
      this.clock.now(),
      { clock: this.clock },
    );
  }

  // Thêm lại plain alias; 409 khi Google chưa nhả địa chỉ của group vừa xóa thì thử lại tới 10 phút (DSN-1/RZ-27), rồi đọc lại thấy alias.
  private async addPlainAlias(address: string, hubAddress: string): Promise<void> {
    const firstCallAt = this.clock.now();
    let conflict: unknown;
    await retryWithBackoff(
      async () => {
        try {
          await this.deps.directory.insertUserAlias(flow, hubAddress, address);
          conflict = undefined;
          return false;
        } catch (error) {
          if (googleErrorInfo(error)?.status !== 409) throw error;
          if (await this.isPlainAlias(address, hubAddress)) {
            conflict = undefined;
            return false;
          }
          conflict = error;
          return true;
        }
      },
      firstCallAt,
      { clock: this.clock },
    );
    if (conflict !== undefined) throw conflict;
    await confirmWithReadBack({ name: 'add_plain_alias', read: () => this.isPlainAlias(address, hubAddress) }, firstCallAt, { clock: this.clock });
  }

  private async step(step: ProvisioningStep, ctx: ProvisioningStepContext): Promise<void> {
    const result = await step.run(ctx);
    if (result.status === 'failed') throw new ItemFailure(result.failure.message);
  }
}

function parseAddresses(body: unknown): string[] {
  const addresses = (body as { addresses?: unknown } | undefined)?.addresses;
  const valid = Array.isArray(addresses) && addresses.length > 0 && addresses.every((address) => typeof address === 'string' && address.includes('@'));
  if (!valid) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  const normalized = (addresses as string[]).map(normalize);
  if (new Set(normalized).size !== normalized.length) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return normalized;
}

function describe(error: unknown): string {
  if (error instanceof ItemFailure) return error.message;
  if (error instanceof AppError) return error.code;
  const info = googleErrorInfo(error);
  return info === undefined ? 'INTERNAL_ERROR' : `Google ${info.status} (${info.reason})`;
}
