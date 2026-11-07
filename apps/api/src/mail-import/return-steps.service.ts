import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { DirectoryClient } from '../google/directory.client';
import { GOOGLE_FLOW, type GoogleFlow } from '../google/google-flow';
import { confirmWithReadBack, googleErrorInfo, systemClock, type ReadBackClock } from '../google/read-back';

// DSN-1/RZ-76: tên bước trở lại hộp thư thật, lưu ở import_run.return_step kèm thời điểm ở return_step_at (migration 0049).
export type ReturnStep = 'copied' | 'alias_removed' | 'renamed' | 'created' | 'caught_up';

// users.insert của tài khoản mới mang địa chỉ alias. SPEC-3 không nêu tên hay mật khẩu: tên lấy display_name của alias, mật khẩu ngẫu nhiên
// buộc đổi ở lần đăng nhập đầu (lựa chọn tối thiểu, chờ owner chốt).
export interface NewGoogleUser {
  primaryEmail: string;
  name: { givenName: string; familyName: string };
  password: string;
  changePasswordAtNextLogin: true;
}

// DirectoryClient chưa có users.insert (google/ ngoài Files của PLAN-4/TK-56) nên nhận qua cổng.
export interface GoogleUserCreator {
  insertUser(flow: GoogleFlow, user: NewGoogleUser): Promise<unknown>;
}

export interface ReturnStatus {
  status: string;
  steps: { step: ReturnStep; at: string }[];
  counts: Record<string, number>;
}

type Directory = Pick<DirectoryClient, 'getUser' | 'getGroup' | 'deleteGroup' | 'updateUserPrimaryEmail'>;

const flow = GOOGLE_FLOW.hub;
const ORDER: ReturnStep[] = ['copied', 'alias_removed', 'renamed', 'created', 'caught_up'];
const normalize = (address: string): string => address.trim().toLowerCase();
const isNotFound = (error: unknown): boolean => googleErrorInfo(error)?.status === 404;

// DSN-1/RZ-76, DSN-1/API-87, SPEC-3/R-32: thứ tự bước Google của alias trở lại hộp thư thật và trạng thái từng bước.
export class ReturnStepsService {
  private readonly clock: ReadBackClock;

  constructor(
    private readonly pool: Pool,
    private readonly directory: Directory,
    private readonly creator: GoogleUserCreator | undefined,
    options: { clock?: ReadBackClock } = {},
  ) {
    this.clock = options.clock ?? systemClock;
  }

  // Tài khoản cũ còn (`renamed` là địa chỉ đã đổi tên): chép vào nó khi alias còn trên hub → gỡ group → đổi tên về địa chỉ → chép bù.
  // Đã xóa (`renamed` undefined): gỡ group → users.insert tài khoản mới mang địa chỉ → chép toàn bộ vào đó.
  async run(input: { runId: string; address: string; displayName: string; renamed: string | undefined; copy: (target: string) => Promise<void> }): Promise<void> {
    const { runId, address, renamed, copy } = input;
    if (renamed !== undefined) {
      await copy(renamed);
      await this.mark(runId, 'copied');
      await this.removeAlias(address);
      await this.mark(runId, 'alias_removed');
      await this.rename(renamed, address);
      await this.mark(runId, 'renamed');
      // SPEC-3/AC-129: thư hub nhận giữa lần chép và lúc gỡ; thư đã có cùng Message-ID không chép lần hai.
      await copy(address);
      await this.mark(runId, 'caught_up');
      return;
    }
    // Chưa có cổng tạo tài khoản thì dừng trước khi gỡ alias, để địa chỉ không mất nơi nhận.
    const creator = this.creator;
    if (creator === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    await this.removeAlias(address);
    await this.mark(runId, 'alias_removed');
    await this.create(creator, address, input.displayName);
    await this.mark(runId, 'created');
    await copy(address);
    await this.mark(runId, 'copied');
  }

  // DSN-1/API-87: trạng thái từng bước kèm thời điểm, số đếm; lượt chạy không thuộc alias hay không có thì 404.
  async status(aliasId: string, runId: string): Promise<ReturnStatus> {
    const { rows } = await this.pool.query<{ status: string; return_step_at: Record<string, string>; folder_counts: Record<string, number> }>(
      "SELECT status, return_step_at, folder_counts FROM import_run WHERE id::text = $1 AND target_alias_id::text = $2 AND kind = 'return_to_mailbox'",
      [runId, aliasId],
    );
    const row = rows[0];
    if (row === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const steps = ORDER.filter((step) => row.return_step_at[step] !== undefined)
      .map((step) => ({ step, at: row.return_step_at[step]! }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return { status: row.status, steps, counts: row.folder_counts };
  }

  private async mark(runId: string, step: ReturnStep): Promise<void> {
    const at = new Date(this.clock.now()).toISOString();
    await this.pool.query('UPDATE import_run SET return_step = $2, return_step_at = return_step_at || jsonb_build_object($2::text, $3::text) WHERE id = $1', [runId, step, at]);
  }

  // SPEC-3/R-32, SPEC-3/AC-81: alias gỡ khỏi hub (group đọc lại thấy đã mất) trước khi địa chỉ về tài khoản thật.
  private async removeAlias(address: string): Promise<void> {
    await confirmWithReadBack(
      {
        name: 'alias_removed',
        write: async () => {
          try {
            await this.directory.deleteGroup(flow, address);
          } catch (error) {
            if (!isNotFound(error)) throw error;
          }
        },
        read: async () => {
          try {
            await this.directory.getGroup(flow, address);
            return false;
          } catch (error) {
            if (isNotFound(error)) return true;
            throw error;
          }
        },
      },
      this.clock.now(),
      { clock: this.clock },
    );
  }

  private async rename(renamed: string, address: string): Promise<void> {
    await confirmWithReadBack(
      { name: 'renamed', write: () => this.directory.updateUserPrimaryEmail(flow, renamed, address), read: () => this.isPrimary(address) },
      this.clock.now(),
      { clock: this.clock },
    );
  }

  private async create(creator: GoogleUserCreator, address: string, displayName: string): Promise<void> {
    const parts = displayName.trim().split(/\s+/);
    const familyName = parts.length > 1 ? parts.pop()! : displayName.trim();
    const givenName = parts.length > 0 ? parts.join(' ') : displayName.trim();
    const user: NewGoogleUser = {
      primaryEmail: address,
      name: { givenName, familyName },
      password: randomBytes(24).toString('base64url'),
      changePasswordAtNextLogin: true,
    };
    await confirmWithReadBack({ name: 'created', write: () => creator.insertUser(flow, user), read: () => this.isPrimary(address) }, this.clock.now(), {
      clock: this.clock,
    });
  }

  private async isPrimary(address: string): Promise<boolean> {
    return normalize((await this.directory.getUser(flow, address)).primaryEmail) === normalize(address);
  }
}
