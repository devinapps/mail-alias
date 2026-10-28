import { Global, Module } from '@nestjs/common';
import { loadConfigFromEnvOrExit } from './config.loader';

export const CONFIG = Symbol('CONFIG');

// Tệp cấu hình theo môi trường (DSN-1/DM-37), đường dẫn lấy từ CONFIG_FILE.
@Global()
@Module({
  providers: [
    {
      provide: CONFIG,
      useFactory: () => loadConfigFromEnvOrExit(process.env),
    },
  ],
  exports: [CONFIG],
})
export class ConfigModule {}
