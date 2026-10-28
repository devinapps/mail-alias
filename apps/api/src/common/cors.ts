import type { NestExpressApplication } from '@nestjs/platform-express';

export interface CorsOptions {
  // Origin web của môi trường, lấy từ cấu hình (web.origin).
  webOrigin: string;
}

// Origin hợp lệ là dạng chuẩn hóa của chính nó (https://host[:cổng], không đường dẫn, không dấu / cuối).
// Đây là lớp phòng thủ thứ hai: lớp thứ nhất là schema cấu hình (web.origin trong config/config.schema.ts) đã bắt origin trần lúc khởi động.
// Chuỗi "null", "*", rỗng, có khoảng trắng hay dấu / cuối đều không phải origin chuẩn.
function canonicalOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string' || !URL.canParse(value)) return undefined;
  const { origin } = new URL(value);
  return origin === value ? origin : undefined;
}

// SPEC-4/R-13, DSN-1/RZ-89: backend chỉ nhận gọi từ trình duyệt của website khác nếu đó là origin web của chính môi trường.
// So khớp nguyên văn bằng === với header Origin (không tiền tố, không regex, không lệch cổng hay scheme).
// Fail-closed: cấu hình thiếu hoặc không phải origin chuẩn thì không origin nào được chấp nhận (không "*", không phản chiếu Origin).
// credentials: true vì phiên đăng nhập là cookie; an toàn vì chỉ áp dụng cho đúng một origin cố định.
// Methods mặc định của gói `cors` và việc phản chiếu Access-Control-Request-Headers là chủ ý: chỉ xảy ra với đúng origin đó,
// origin khác không nhận header CORS nào.
export function configureCors(app: NestExpressApplication, { webOrigin }: CorsOptions): void {
  const allowed = canonicalOrigin(webOrigin);
  // Giữ lại: kiểm chứng (gỡ middleware thì test Vary đỏ) cho thấy gói `cors` chỉ thêm Vary: Origin khi cho phép origin,
  // phản hồi từ chối không có Vary. Phản hồi phụ thuộc Origin kể cả khi từ chối nên bộ nhớ đệm phải phân biệt theo Origin.
  app.use((_request: unknown, response: { vary(field: string): void }, next: () => void) => {
    response.vary('Origin');
    next();
  });
  app.enableCors({
    origin: (requestOrigin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
      callback(null, allowed !== undefined && requestOrigin === allowed);
    },
    credentials: true,
  });
}
