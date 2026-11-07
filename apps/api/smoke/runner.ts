import { CleanupLedger } from './cleanup-ledger';

export interface StepOutcome {
  // Đọc lại từ Google: true khi thay đổi của bước thật sự có trên Google.
  verify: () => Promise<boolean>;
}

export interface SmokeStep {
  name: string;
  run: (ledger: CleanupLedger) => Promise<StepOutcome>;
}

export interface SmokeFailure {
  step: string;
  phase: 'run' | 'verify' | 'cleanup';
  error: unknown;
}

export interface SmokeResult {
  ok: boolean;
  failures: SmokeFailure[];
}

// SPEC-4/R-22, DSN-1/RZ-98: chạy các bước theo thứ tự, đọc lại sau mỗi thay đổi,
// dọn trong `finally`; đọc lại không thấy hay dọn lỗi đều làm cả lượt lỗi.
export class SmokeRunner {
  constructor(private readonly steps: SmokeStep[]) {}

  async run(): Promise<SmokeResult> {
    const ledger = new CleanupLedger();
    const failures: SmokeFailure[] = [];
    try {
      for (const step of this.steps) {
        const failure = await runStep(step, ledger);
        if (failure) {
          failures.push(failure);
          break;
        }
      }
    } finally {
      for (const f of await ledger.drain()) {
        failures.push({ step: f.label, phase: 'cleanup', error: f.error });
      }
    }
    return { ok: failures.length === 0, failures };
  }
}

async function runStep(step: SmokeStep, ledger: CleanupLedger): Promise<SmokeFailure | undefined> {
  let outcome: StepOutcome;
  try {
    outcome = await step.run(ledger);
  } catch (error) {
    return { step: step.name, phase: 'run', error };
  }
  try {
    if (await outcome.verify()) return undefined;
    return { step: step.name, phase: 'verify', error: new Error('Đọc lại từ Google không thấy thay đổi') };
  } catch (error) {
    return { step: step.name, phase: 'verify', error };
  }
}
