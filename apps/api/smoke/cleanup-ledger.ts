export interface CleanupFailure {
  label: string;
  error: unknown;
}

// SPEC-4/R-22, DSN-1/RZ-98: sổ dọn ghi mọi đối tượng smoke tạo ra để dọn trong `finally`.
export class CleanupLedger {
  private readonly entries: { label: string; undo: () => Promise<void> }[] = [];

  record(label: string, undo: () => Promise<void>): void {
    this.entries.push({ label, undo });
  }

  // Dọn theo thứ tự ngược, dọn hết mọi mục kể cả khi một mục lỗi; trả về các mục lỗi.
  async drain(): Promise<CleanupFailure[]> {
    const failures: CleanupFailure[] = [];
    for (let entry = this.entries.pop(); entry; entry = this.entries.pop()) {
      try {
        await entry.undo();
      } catch (error) {
        failures.push({ label: entry.label, error });
      }
    }
    return failures;
  }
}
