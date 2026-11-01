import { randomBytes } from 'node:crypto';
import { type DynamicModule, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { ALIAS_OBJECT_LOOKUP } from '../common/guards/alias-isolation.guard';
import { FilesController } from '../temp-files/files.controller';
import { AttachmentLinkService, LINK_SIGNING_KEY } from './attachment-list';
import { AttachmentsController } from './attachments.controller';
import { ComposeController } from './compose.controller';
import { ComposePrefillService } from './compose-prefill';
import { MailOwnershipLookup } from './mail-ownership.lookup';
import { ReadStateController } from './read-state.controller';
import { ReadStateService } from './read-state.service';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';
import { SendController } from './send.controller';
import { SendService } from './send.service';
import { ThreadActionsController } from './thread-actions.controller';
import { ThreadActionsService, UNDO_SIGNING_KEY } from './thread-actions.service';
import { ThreadDetailController } from './thread-detail.controller';
import { ThreadDetailService } from './thread-detail.service';
import { ThreadListController } from './thread-list.controller';
import { ThreadListService } from './thread-list.service';

export interface MailModuleOptions {
  // Module và provider ngoài (nguồn danh sách THREAD_LIST_SOURCE của TK-10 và TK-11, client Gmail) mà dịch vụ mail cần.
  imports?: ModuleMetadata['imports'];
  providers?: Provider[];
}

// DSN-1/CMP-06. Controller mail đều mang @Roles('alias') (SPEC-3/R-29).
@Module({})
export class MailModule {
  static register({ imports = [], providers = [] }: MailModuleOptions = {}): DynamicModule {
    return {
      module: MailModule,
      // Global để AliasIsolationGuard (APP_GUARD của GuardsModule) nhận được cổng tra sở hữu mail mà không phải sửa AppModule (DSN-1/RZ-48).
      global: true,
      imports: [AccountsModule, ...imports],
      controllers: [ThreadListController, ThreadDetailController, ReadStateController, ThreadActionsController, ComposeController, SendController, AttachmentsController, FilesController, SearchController],
      providers: [ThreadListService, ThreadDetailService, ReadStateService, ThreadActionsService, SearchService, SendService, AttachmentLinkService,
        // Mặc định là khóa ngẫu nhiên của tiến trình (an toàn, Undo chỉ sống 10 giây); AppModule tiêm khóa SSM thật qua `providers` (ghi đè, đứng sau).
        { provide: UNDO_SIGNING_KEY, useFactory: () => randomBytes(32).toString('hex') },
        // Khóa link tải đính kèm (DSN-1/RZ-64): cùng cách và cùng chỗ tiêm khóa thật với UNDO_SIGNING_KEY; link chỉ sống 5 phút.
        { provide: LINK_SIGNING_KEY, useFactory: () => randomBytes(32).toString('hex') },
        ComposePrefillService, MailOwnershipLookup, { provide: ALIAS_OBJECT_LOOKUP, useExisting: MailOwnershipLookup }, ...providers],
      exports: [ALIAS_OBJECT_LOOKUP],
    };
  }
}
