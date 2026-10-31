import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { HistoryProcessor } from './history-processor';
import { MailIndexRepository } from './mail-index.repository';
import { StateWriter } from './state-writer';

// DSN-1/CMP-07. Pool lấy từ DbModule (toàn cục, DSN-1/CMP-15). GmailMailClient đến từ module Google của ứng dụng
// (GoogleModule.register cần cấu hình môi trường nên module này nhận nó làm tham số).
@Module({})
export class MailIndexModule {
  static register(google: Type<unknown> | DynamicModule): DynamicModule {
    return {
      module: MailIndexModule,
      imports: [google],
      providers: [MailIndexRepository, StateWriter, HistoryProcessor],
      exports: [HistoryProcessor, MailIndexRepository, StateWriter],
    };
  }
}
