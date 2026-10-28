import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfigFromEnvOrExit } from './common/config/config.loader';
import { configureCors } from './common/cors';
import { configureHttp } from './common/errors/http-exception.filter';
import { createLogger } from './common/logging/logger';

async function bootstrap(): Promise<void> {
  const config = loadConfigFromEnvOrExit(process.env);
  // Khi ConfigModule được import vào AppModule, lấy cấu hình bằng app.get(CONFIG) thay vì gọi lại loadConfigFromEnvOrExit (tránh nạp hai lần).
  // bodyParser: false để configureHttp đăng ký body parser với giới hạn từ cấu hình (DSN-1/RZ-93).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configureCors(app, { webOrigin: config.web.origin }); // DSN-1/RZ-89
  configureHttp(app, { bodyLimitBytes: config.http.body_limit_bytes, logger: createLogger() });
  await app.listen(Number(process.env.PORT ?? 3000));
}

void bootstrap();
