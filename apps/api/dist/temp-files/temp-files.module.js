"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var TempFilesModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TempFilesModule = void 0;
const common_1 = require("@nestjs/common");
const account_delete_service_1 = require("../accounts/account-delete.service");
const config_module_1 = require("../common/config/config.module");
const db_module_1 = require("../db/db.module");
const drafts_controller_1 = require("./drafts.controller");
const quota_service_1 = require("./quota.service");
const staged_file_cleaner_1 = require("./staged-file.cleaner");
const staged_file_repository_1 = require("./staged-file.repository");
const temp_file_store_1 = require("./temp-file-store");
const upload_controller_1 = require("./upload.controller");
const upload_service_1 = require("./upload.service");
// DSN-1/CMP-12: tệp tạm đính kèm.
let TempFilesModule = TempFilesModule_1 = class TempFilesModule {
    static register({ tempDir }) {
        return {
            module: TempFilesModule_1,
            controllers: [upload_controller_1.UploadController],
            providers: [staged_file_repository_1.StagedFileRepository, upload_service_1.UploadService, { provide: quota_service_1.QuotaService, inject: [db_module_1.PG_POOL], useFactory: (pool) => new quota_service_1.QuotaService(pool) }, { provide: temp_file_store_1.TempFileStore, useValue: new temp_file_store_1.TempFileStore(tempDir) }],
            exports: [temp_file_store_1.TempFileStore, staged_file_repository_1.StagedFileRepository],
        };
    }
    // PLAN-4/TK-61: bản nối vào AppModule. mail.temp_dir và limits.unsent_upload_per_alias_bytes đọc từ CONFIG lúc khởi tạo (tệp cấu hình chỉ nạp được khi ứng dụng
    // khởi động). Toàn cục để AccountsModule nhận STAGED_FILE_CLEANER (không import TempFilesModule), cổng xóa alias của PLAN-3/TK-19.
    // cleaner=false: không cấp STAGED_FILE_CLEANER (test tự cấp bản của mình, harness không để hai module toàn cục cấp cùng một token).
    static registerFromConfig({ cleaner = true } = {}) {
        return {
            module: TempFilesModule_1,
            global: true,
            controllers: [upload_controller_1.UploadController, drafts_controller_1.DraftsController],
            providers: [
                staged_file_repository_1.StagedFileRepository,
                { provide: temp_file_store_1.TempFileStore, inject: [config_module_1.CONFIG], useFactory: (config) => new temp_file_store_1.TempFileStore(config.mail.temp_dir) },
                { provide: quota_service_1.QuotaService, inject: [db_module_1.PG_POOL, config_module_1.CONFIG], useFactory: (pool, config) => new quota_service_1.QuotaService(pool, config.limits.unsent_upload_per_alias_bytes) },
                upload_service_1.UploadService,
                ...(cleaner ? [{ provide: account_delete_service_1.STAGED_FILE_CLEANER, inject: [temp_file_store_1.TempFileStore], useFactory: (store) => new staged_file_cleaner_1.StagedFileCleanerImpl(store) }] : []),
            ],
            exports: [temp_file_store_1.TempFileStore, staged_file_repository_1.StagedFileRepository, ...(cleaner ? [account_delete_service_1.STAGED_FILE_CLEANER] : [])],
        };
    }
};
exports.TempFilesModule = TempFilesModule;
exports.TempFilesModule = TempFilesModule = TempFilesModule_1 = __decorate([
    (0, common_1.Module)({})
], TempFilesModule);
