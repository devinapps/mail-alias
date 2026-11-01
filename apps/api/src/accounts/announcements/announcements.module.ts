import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { DbModule } from '../../db/db.module';
import { AnnouncementValidator } from './announcement.validator';
import { AnnouncementRecipients, AnnouncementsController } from './announcements.controller';

// Thông báo của admin (DSN-1/CMP-03, DSN-1/API-56). AuditModule cấp AuditService cho @AuditAction (DSN-1/RZ-44).
// Chưa nối vào AppModule: nối khi PLAN-3/TK-51 xong (tệp app.module.ts thuộc task đó).
@Module({
  imports: [DbModule, AuditModule],
  controllers: [AnnouncementsController],
  providers: [AnnouncementValidator, AnnouncementRecipients],
})
export class AnnouncementsModule {}
