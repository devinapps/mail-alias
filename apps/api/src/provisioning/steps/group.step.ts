import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/error-codes';
import { DirectoryClient, type GroupSettings } from '../../google/directory.client';
import { GoogleNotFoundError } from '../../google/google-errors';
import type { GoogleFlow } from '../../google/google-flow';
import { ConflictHolderError, ReadBackTimeoutError, confirmWithReadBack, googleErrorInfo, type ReadBackClock } from '../../google/read-back';
import { DIRECTORY_CONFLICT_CODE, DirectoryConflictChecker } from '../directory-conflict.checker';

// PLAN-3/TK-12, SPEC-2/R-05, DSN-1/RZ-26: bước `group` của cấp phát. Mọi bước cấp phát (TK-13 ghép) theo cùng một dạng: `{ name, run(ctx) }`,
// `run` không ném lỗi Google hay lỗi hết hạn mà trả StepResult mang tên bước; lỗi không lường trước (lỗi lập trình) vẫn ném.
export interface ProvisioningStepContext {
  flow: GoogleFlow;
  // Địa chỉ alias đã chuẩn hóa (lowercase) và địa chỉ hộp thư của hub dự định.
  address: string;
  hubAddress: string;
  // Đồng hồ tiêm vào cho mọi chờ đợi (test: FakeClock; chạy thật: systemClock).
  clock: ReadBackClock;
  // Mốc (ms của đồng hồ tiêm vào) của lần gọi đầu của bước, giữ nguyên qua các lần chạy lại (provisioning_step.first_call_at); thiếu thì là lúc bước bắt đầu.
  firstCallAt?: number;
}

export type StepFailureKind = 'timeout' | 'conflict' | 'google_error';

export interface StepFailure {
  kind: StepFailureKind;
  // Chỉ chứa chữ của ứng dụng (tên bước, loại bên giữ, mã Google), không chứa thân phản hồi hay token của Google.
  message: string;
  // kind = conflict: loại bên giữ địa chỉ (workspace_user, workspace_user_alias, group); thiếu khi không tra ra.
  holder?: string;
  googleStatus?: number;
  googleReason?: string;
}

export type StepResult =
  | { step: string; status: 'done'; firstCallAt: number }
  | { step: string; status: 'failed'; firstCallAt: number; failure: StepFailure };

export interface ProvisioningStep {
  readonly name: string;
  run(ctx: ProvisioningStepContext): Promise<StepResult>;
}

export const GROUP_STEP_NAME = 'group';

// SPEC-2/R-05: nhận mail từ mọi người, chỉ tham gia qua lời mời, không thành viên ngoài, không kiểm duyệt, có lưu trữ thư. Tên và giá trị trường theo
// Groups Settings API; "có lưu trữ" là isArchived (archiveOnly là việc khác: đóng group với thư mới, không được đặt).
export const GROUP_SETTINGS: Readonly<Record<string, string>> = Object.freeze({
  whoCanPostMessage: 'ANYONE_CAN_POST',
  whoCanJoin: 'INVITED_CAN_JOIN',
  allowExternalMembers: 'false',
  messageModerationLevel: 'MODERATE_NONE',
  isArchived: 'true',
});

const normalize = (address: string): string => address.trim().toLowerCase();

@Injectable()
export class GroupStep implements ProvisioningStep {
  readonly name = GROUP_STEP_NAME;

  constructor(
    @Inject(DirectoryClient) private readonly directory: Pick<DirectoryClient, 'insertGroup' | 'getGroup' | 'updateGroupSettings' | 'getGroupSettings' | 'insertMember' | 'listMembers'>,
    @Inject(DirectoryConflictChecker) private readonly conflicts: Pick<DirectoryConflictChecker, 'assertAddressFree'>,
  ) {}

  async run(ctx: ProvisioningStepContext): Promise<StepResult> {
    const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
    try {
      await this.apply(ctx, firstCallAt);
      return { step: this.name, status: 'done', firstCallAt };
    } catch (error) {
      return { step: this.name, status: 'failed', firstCallAt, failure: this.toFailure(error) };
    }
  }

  private async apply(ctx: ProvisioningStepContext, firstCallAt: number): Promise<void> {
    // Giai đoạn 1: groups.insert. Xung đột 409 không tự nó là thành công (SPEC-2/R-06): chỉ nhận khi group của chính địa chỉ này có hub là thành viên
    // (chạy lại bước đã tạo sẵn), nên group hay user của bên khác không bao giờ bị đổi cài đặt. `read` trả true ngay: việc đọc lại có hạn 10 phút
    // là một lần ở giai đoạn 2, vì độ trễ lan truyền của ba lệnh ghi chạy song song chứ không cộng dồn.
    await confirmWithReadBack(
      {
        name: this.name,
        write: () => this.directory.insertGroup(ctx.flow, { email: ctx.address, name: ctx.address }),
        read: async () => true,
        conflict: { intendedHolder: ctx.hubAddress, lookupHolder: () => this.lookupHolder(ctx) },
      },
      firstCallAt,
      { clock: ctx.clock },
    );

    // Giai đoạn 2: cài đặt và thành viên duy nhất là hub (SPEC-2/R-05), chỉ xong khi đọc lại đúng cả hai (DSN-1/RZ-26).
    await confirmWithReadBack(
      {
        name: this.name,
        write: async () => {
          await this.directory.updateGroupSettings(ctx.flow, ctx.address, { ...GROUP_SETTINGS });
          await this.insertHubMember(ctx);
        },
        read: () => this.readBack(ctx),
      },
      firstCallAt,
      { clock: ctx.clock },
    );
  }

  // 409 của members.insert nghĩa là hub đã là thành viên (chạy lại): bỏ qua, và vẫn chỉ tính xong khi đọc lại thấy danh sách đúng [hub].
  private async insertHubMember(ctx: ProvisioningStepContext): Promise<void> {
    try {
      await this.directory.insertMember(ctx.flow, ctx.address, { email: ctx.hubAddress });
    } catch (error) {
      if (googleErrorInfo(error)?.status !== 409) throw error;
    }
  }

  // Đọc lại từ Google: cài đặt đúng từng giá trị và danh sách thành viên đúng duy nhất hub. 404 do đọc lại (chưa lan truyền) được confirmWithReadBack tính là chưa thấy.
  private async readBack(ctx: ProvisioningStepContext): Promise<boolean> {
    const settings: GroupSettings = await this.directory.getGroupSettings(ctx.flow, ctx.address);
    if (!Object.entries(GROUP_SETTINGS).every(([field, value]) => settings[field] === value)) return false;
    const members = await this.directory.listMembers(ctx.flow, ctx.address);
    return members.length === 1 && normalize(members[0]!.email) === normalize(ctx.hubAddress);
  }

  // Bên giữ địa chỉ sau 409: loại bên giữ từ bộ kiểm directory (TK-11); nếu bộ kiểm cho qua mà group của địa chỉ có thật (ngoại lệ gửi lại: hub là thành viên)
  // thì bên giữ là hub dự định; nếu cho qua vì không thấy gì (Google chưa lan truyền) thì không tra ra bên giữ và bước thất bại.
  private async lookupHolder(ctx: ProvisioningStepContext): Promise<string | undefined> {
    try {
      await this.conflicts.assertAddressFree(ctx.flow, { address: ctx.address, resend: { hubAddress: ctx.hubAddress } });
    } catch (error) {
      if (error instanceof AppError && error.code === DIRECTORY_CONFLICT_CODE) return (error.details as { holder?: string } | undefined)?.holder;
      throw error;
    }
    try {
      await this.directory.getGroup(ctx.flow, ctx.address);
      return ctx.hubAddress;
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return undefined;
      throw error;
    }
  }

  private toFailure(error: unknown): StepFailure {
    if (error instanceof ReadBackTimeoutError) return { kind: 'timeout', message: error.message };
    if (error instanceof ConflictHolderError) return { kind: 'conflict', message: error.message, ...(error.holder === undefined ? {} : { holder: error.holder }) };
    const info = googleErrorInfo(error);
    if (info === undefined) throw error;
    return {
      kind: 'google_error',
      message: `Bước "${this.name}" gặp lỗi Google ${info.status} (${info.reason})`,
      googleStatus: info.status,
      googleReason: info.reason,
    };
  }
}
