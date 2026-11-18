"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnnouncementsModule = void 0;
const common_1 = require("@nestjs/common");
const audit_module_1 = require("../../audit/audit.module");
const db_module_1 = require("../../db/db.module");
const announcement_validator_1 = require("./announcement.validator");
const announcements_controller_1 = require("./announcements.controller");
// Thông báo của admin (DSN-1/CMP-03, DSN-1/API-56). AuditModule cấp AuditService cho @AuditAction (DSN-1/RZ-44).
// Chưa nối vào AppModule: nối khi PLAN-3/TK-51 xong (tệp app.module.ts thuộc task đó).
let AnnouncementsModule = class AnnouncementsModule {
};
exports.AnnouncementsModule = AnnouncementsModule;
exports.AnnouncementsModule = AnnouncementsModule = __decorate([
    (0, common_1.Module)({
        imports: [db_module_1.DbModule, audit_module_1.AuditModule],
        controllers: [announcements_controller_1.AnnouncementsController],
        providers: [announcement_validator_1.AnnouncementValidator, announcements_controller_1.AnnouncementRecipients],
    })
], AnnouncementsModule);
