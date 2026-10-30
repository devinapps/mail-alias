import { Global, Module } from '@nestjs/common';
import { SESSION_CLOCK } from '../auth/session.service';

// Một đồng hồ của app dùng chung (phiên, khóa tạm, cảnh báo sự cố): một đối tượng duy nhất để test thay giờ ở một chỗ.
@Global()
@Module({
  providers: [{ provide: SESSION_CLOCK, useValue: { now: () => new Date() } }],
  exports: [SESSION_CLOCK],
})
export class ClockModule {}
