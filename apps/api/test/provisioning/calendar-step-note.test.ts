import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import type { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import type { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { DeferredWorkspacePreparer } from '../../src/provisioning/deferred-workspace-preparer';
import { GoogleWorkspacePreparer } from '../../src/provisioning/google-workspace-preparer';
import { CalendarStep } from '../../src/provisioning/steps/calendar.step';
import { DriveFolderStep } from '../../src/provisioning/steps/drive-folder.step';
import type { ProvisioningStepContext } from '../../src/provisioning/steps/group.step';
import { DEFERRED_NOTE, type WorkspacePreparer } from '../../src/provisioning/workspace-preparer.port';

// PLAN-9/TK-24, DSN-1/RZ-25: dấu hoãn theo từng bước. Bước `calendar` gọi Google thật (GoogleWorkspacePreparer, lịch giả) thì không mang
// DEFERRED_NOTE; `drive_folder` vẫn hoãn nên vẫn mang. DeferredWorkspacePreparer (SPEC-2/R-04) hoãn cả hai.
const ctx: ProvisioningStepContext = {
  flow: undefined as never,
  address: 'lan@example.com',
  hubAddress: 'hub1@example.com',
  clock: { now: () => 0, sleep: async () => undefined },
};

const googlePreparer = (): GoogleWorkspacePreparer => {
  const created = new Set<string>();
  const repository = { accountIdByAddress: async () => 'acc-1' } as unknown as AliasCalendarRepository;
  const calendars = {
    ensure: async (id: string) => void created.add(id),
    exists: async (id: string) => created.has(id),
  } as unknown as AliasCalendarService;
  return new GoogleWorkspacePreparer(repository, calendars, new DeferredWorkspacePreparer());
};

const notes = async (preparer: WorkspacePreparer): Promise<[unknown, unknown]> => {
  const calendar = await new CalendarStep(preparer).run(ctx);
  const drive = await new DriveFolderStep(preparer).run(ctx);
  expect(calendar.status).toBe('done');
  expect(drive.status).toBe('done');
  return [(calendar as { note?: string }).note, (drive as { note?: string }).note];
};

describe('dấu hoãn theo bước (PLAN-9/TK-24)', () => {
  it('DSN-1/RZ-25 GoogleWorkspacePreparer: bước calendar không mang DEFERRED_NOTE, bước drive_folder vẫn mang', async () => {
    const [calendar, drive] = await notes(googlePreparer());
    expect(calendar).toBeUndefined();
    expect(drive).toBe(DEFERRED_NOTE);
  });

  it('SPEC-2/R-04 DeferredWorkspacePreparer: cả hai bước mang DEFERRED_NOTE', async () => {
    const [calendar, drive] = await notes(new DeferredWorkspacePreparer());
    expect(calendar).toBe(DEFERRED_NOTE);
    expect(drive).toBe(DEFERRED_NOTE);
  });
});
