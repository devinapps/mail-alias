import type { NestExpressApplication } from '@nestjs/platform-express';

export interface CorsOptions {
  // Origin web của môi trường, lấy từ cấu hình (web.origin).
  webOrigin: string;
}

// Origin hợp lệ là dạng chuẩn hóa của chính nó (https://host[:cổng], không đường dẫn, không dấu / cuối).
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
export function configureCors(app: NestExpressApplication, { webOrigin }: CorsOptions): void {
  const allowed = canonicalOrigin(webOrigin);
  // Phản hồi phụ thuộc Origin kể cả khi từ chối: bộ nhớ đệm không được dùng phản hồi từ chối cho origin hợp lệ.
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
