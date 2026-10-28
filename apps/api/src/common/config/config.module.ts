import { Global, Module } from '@nestjs/common';
import { loadConfigOrExit } from './config.loader';

export const CONFIG = Symbol('CONFIG');

// Tệp cấu hình theo môi trường (DSN-1/DM-37) do pipeline chép lên máy; đường dẫn lấy từ CONFIG_FILE.
@Global()
@Module({
  providers: [
    {
      provide: CONFIG,
      useFactory: () => {
        const file = process.env.CONFIG_FILE;
        if (!file) {
          console.error('Thiếu biến môi trường CONFIG_FILE (đường dẫn tới tệp cấu hình của môi trường)');
          return process.exit(1);
        }
        return loadConfigOrExit(file);
      },
    },
  ],
  exports: [CONFIG],
})
export class ConfigModule {}
