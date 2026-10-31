import { Controller, Get } from '@nestjs/common';
import { Roles } from '../common/guards/roles.guard';
import { HubLoadReader } from './hub-load.reader';
import { HubRepository } from './hub.repository';

export interface HubListItem {
  id: string;
  address: string;
  state: 'enabled' | 'disabled';
  retiring: boolean;
  capacity: number;
  load_google: number;
  stored_load: number;
  unreachable_since: Date | null;
}

export interface SelectableHubs {
  items: { id: string; address: string; load: number; capacity: number }[];
  default_hub_id: string | null;
}

// SPEC-2/P-05, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Route chỉ đọc nên không gắn @AuditAction.
@Roles('admin')
@Controller('api/admin/hubs')
export class HubsController {
  constructor(
    private readonly hubs: HubRepository,
    private readonly loads: HubLoadReader,
  ) {}

  // DSN-1/API-38, SPEC-2/R-12, R-13: tải Google đọc ngay lúc gọi và `stored_load` chỉ hiển thị, hai số riêng nhau.
  @Get()
  async list(): Promise<{ items: HubListItem[] }> {
    const rows = await this.hubs.listAll();
    const loads = await Promise.all(rows.map((row) => this.loads.read(row.address)));
    return {
      items: rows.map((row, index) => ({
        id: row.id,
        address: row.address,
        state: row.state,
        retiring: row.retiring,
        capacity: row.capacity,
        load_google: loads[index]!.count,
        stored_load: row.stored_load,
        unreachable_since: row.unreachable_since,
      })),
    };
  }

  // DSN-1/API-39, SPEC-2/R-11, R-02, DSN-1/RZ-32, RZ-33: chỉ hub enabled, không retiring, tải (Google + chỗ giữ) nhỏ hơn sức chứa; mặc định là hub ít tải
  // nhất, hòa thì hub đứng trước trong thứ tự thêm (ứng viên đã sắp theo created_at và `<` giữ hub đầu tiên).
  @Get('selectable')
  async selectable(): Promise<SelectableHubs> {
    const candidates = await this.hubs.listSelectableCandidates();
    const measured = await Promise.all(
      candidates.map(async (hub) => {
        const google = await this.loads.read(hub.address);
        return { hub, load: google.count + (await this.hubs.countHeldSlots(hub.id, google.addresses)) };
      }),
    );
    const open = measured.filter(({ hub, load }) => load < hub.capacity);
    let best: (typeof open)[number] | undefined;
    for (const entry of open) if (best === undefined || entry.load < best.load) best = entry;
    return {
      items: open.map(({ hub, load }) => ({ id: hub.id, address: hub.address, load, capacity: hub.capacity })),
      default_hub_id: best?.hub.id ?? null,
    };
  }
}
