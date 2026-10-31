"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
const config_loader_1 = require("./common/config/config.loader");
const cors_1 = require("./common/cors");
const http_exception_filter_1 = require("./common/errors/http-exception.filter");
const logger_1 = require("./common/logging/logger");
async function bootstrap() {
    const config = (0, config_loader_1.loadConfigFromEnvOrExit)(process.env);
    // Khi ConfigModule được import vào AppModule, lấy cấu hình bằng app.get(CONFIG) thay vì gọi lại loadConfigFromEnvOrExit (tránh nạp hai lần).
    // bodyParser: false để configureHttp đăng ký body parser với giới hạn từ cấu hình (DSN-1/RZ-93).
    const app = await core_1.NestFactory.create(app_module_1.AppModule, { bodyParser: false });
    (0, cors_1.configureCors)(app, { webOrigin: config.web.origin }); // DSN-1/RZ-89
    (0, http_exception_filter_1.configureHttp)(app, { bodyLimitBytes: config.http.body_limit_bytes, logger: (0, logger_1.createLogger)() });
    await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();
