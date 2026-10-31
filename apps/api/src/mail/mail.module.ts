import { type DynamicModule, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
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
      imports: [AccountsModule, ...imports],
      controllers: [ThreadListController],
      providers: [ThreadListService, ...providers],
    };
  }
}
