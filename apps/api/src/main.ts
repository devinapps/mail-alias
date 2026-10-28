import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfigFromEnvOrExit } from './common/config/config.loader';
import { configureHttp } from './common/errors/http-exception.filter';
import { createLogger } from './common/logging/logger';

async function bootstrap(): Promise<void> {
  const config = loadConfigFromEnvOrExit(process.env);
  // bodyParser: false để configureHttp đăng ký body parser với giới hạn từ cấu hình (DSN-1/RZ-93).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configureHttp(app, { bodyLimitBytes: config.http.body_limit_bytes, logger: createLogger() });
  await app.listen(Number(process.env.PORT ?? 3000));
}

void bootstrap();
