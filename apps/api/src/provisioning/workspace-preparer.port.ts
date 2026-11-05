import type { GoogleFlow } from '../google/google-flow';

// DSN-1/RZ-25: bước `calendar` và `drive_folder` đi qua cổng này. DSN-1 chưa nêu API Calendar hay Drive, mạo danh ai, tên lịch và thư mục
// (xem Notes của PLAN-3), nên chưa có bản gọi Google thật; chỉ có bản giả bên dưới.
// PLAN-3/TK-54: dấu ghi vào provisioning_step.error_text của bước `done` khi preparer chỉ hoãn (không gọi Google); bản Google thật lọc dòng mang dấu này để chạy bù.
export const DEFERRED_NOTE = 'chưa thực hiện (hoãn cho MVP)';

export type DeferrableStep = 'calendar' | 'drive_folder';

export interface WorkspacePreparer {
  // PLAN-9/TK-24: các bước mà ensure*/has* không gọi Google; bước có trong tập ghi done kèm DEFERRED_NOTE, bước khác không.
  readonly deferredSteps?: ReadonlySet<DeferrableStep>;
  // ensure*: tạo nếu chưa có (idempotent); has*: đọc lại từ Google, true khi đã thấy.
  ensureCalendar(flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<void>;
  hasCalendar(flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<boolean>;
  ensureDriveFolder(flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<void>;
  hasDriveFolder(flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<boolean>;
}

export const WORKSPACE_PREPARER = Symbol('WORKSPACE_PREPARER');

// Bản giả trong bộ nhớ. `neverVisible`: đọc lại không bao giờ thấy (để thử hạn 10 phút).
export class InMemoryWorkspacePreparer implements WorkspacePreparer {
  readonly calls: [string, string][] = [];
  private readonly calendars = new Set<string>();
  private readonly folders = new Set<string>();

  constructor(private readonly options: { neverVisible?: boolean } = {}) {}

  async ensureCalendar(_flow: GoogleFlow, target: { address: string }): Promise<void> {
    this.calls.push(['calendar', target.address]);
    this.calendars.add(target.address);
  }
  async hasCalendar(_flow: GoogleFlow, target: { address: string }): Promise<boolean> {
    return this.options.neverVisible !== true && this.calendars.has(target.address);
  }
  async ensureDriveFolder(_flow: GoogleFlow, target: { address: string }): Promise<void> {
    this.calls.push(['drive_folder', target.address]);
    this.folders.add(target.address);
  }
  async hasDriveFolder(_flow: GoogleFlow, target: { address: string }): Promise<boolean> {
    return this.options.neverVisible !== true && this.folders.has(target.address);
  }
}
