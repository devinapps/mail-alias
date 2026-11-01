import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { withSessionAdvisoryLock } from '../db/transaction';

// SPEC-2/R-04: địa chỉ đang được xử lý (tạo, gửi lại, chuyển hoặc xóa) hay hub chỉ còn chỗ cuối mà một lần cấp phát đang giữ. HTTP 409, web ánh xạ thành "đang xử lý".
export const PROCESSING_CODE = 'PROCESSING';
export const processing = (): AppError => new AppError(PROCESSING_CODE, 409);

// DSN-1/RZ-25 bước 1: khóa tư vấn theo địa chỉ, không chờ. Giữ suốt `fn` (cả lần tạo, gửi lại, chuyển hay xóa địa chỉ đó), nhả ở finally;
// tiến trình chết thì kết nối đóng và PostgreSQL nhả khóa (withSessionAdvisoryLock). Không lấy được thì 409 "đang xử lý", `fn` không chạy.
@Injectable()
export class AddressLock {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async run<T>(address: string, fn: () => Promise<T>): Promise<T> {
    // SPEC-1/R-01: địa chỉ không phân biệt hoa thường nên hai cách viết cùng một khóa.
    const result = await withSessionAdvisoryLock(this.pool, `addr:${address.trim().toLowerCase()}`, fn);
    if (!result.acquired) throw processing();
    return result.value;
  }
}
