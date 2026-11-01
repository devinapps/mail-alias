import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { AuditAction } from '../audit/audit-action.decorator';
import { AppError } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { HubLoadReader } from './hub-load.reader';
import { HubAdminService } from './hub-admin.service';
import { HubRepository, type HubRow } from './hub.repository';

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
    private readonly admin: HubAdminService,
  ) {}

  // DSN-1/API-40, SPEC-2/R-13, R-23: thêm hub chỉ bằng địa chỉ; audit đúng một bản ghi kể cả khi bị từ chối (target là địa chỉ).
  @Post()
  @HttpCode(201)
  @AuditAction('hub_add', { target: (request) => (typeof (request.body as { address?: unknown } | undefined)?.address === 'string' ? (request.body as { address: string }).address : undefined) })
  async add(@Body() body: { address?: unknown }): Promise<{ hub: HubRow }> {
    if (typeof body?.address !== 'string' || body.address.trim() === '') throw new AppError('INVALID_HUB_INPUT', 400);
    return { hub: await this.admin.add(body.address) };
  }

  // DSN-1/API-41, SPEC-2/R-13, X-16: tắt hub, từ chối khi hub còn alias hoặc đã tắt.
  @Post(':id/disable')
  @HttpCode(200)
  @AuditAction('hub_disable')
  disable(@Param('id') id: string): Promise<{ state: 'disabled' }> {
    return this.admin.disable(id);
  }

  // DSN-1/API-42, SPEC-2/R-13, X-15: bật lại khi còn mạo danh được hộp thư, ngược lại 422 kèm lời giải thích.
  @Post(':id/enable')
  @HttpCode(200)
  @AuditAction('hub_enable')
  enable(@Param('id') id: string): Promise<{ state: 'enabled' }> {
    return this.admin.enable(id);
  }

  // DSN-1/API-43, SPEC-2/R-13, R-12: sức chứa 1..30; accepting_new là hub enabled, không retiring và tải (Google + chỗ giữ) nhỏ hơn sức chứa mới.
  @Patch(':id/capacity')
  @AuditAction('hub_capacity')
  async setCapacity(@Param('id') id: string, @Body() body: { capacity?: unknown }): Promise<{ capacity: number; accepting_new: boolean }> {
    const hub = await this.admin.setCapacity(id, body?.capacity);
    const google = await this.loads.read(hub.address);
    const load = google.count + (await this.hubs.countHeldSlots(hub.id, google.addresses));
    return { capacity: hub.capacity, accepting_new: hub.state === 'enabled' && !hub.retiring && load < hub.capacity };
  }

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
