import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOAD_ACCOUNT_COUNT, loadAccountAddress } from '../load/seed-load-accounts';

// Chạy thật cần staging (PLAN-2/TK-27, CẦN OWNER); ở đây chỉ phân tích tệp kịch bản.
const script = readFileSync(join(__dirname, '../load/login.k6.js'), 'utf8');

describe('kịch bản k6 đăng nhập (DSN-1/RZ-85)', () => {
  it('SPEC-1/AC-45 đúng 180 người dùng đồng thời, lặp 10 phút', () => {
    expect(script).toMatch(/executor:\s*'constant-vus'/);
    expect(script).toMatch(/vus:\s*180\b/);
    expect(script).toMatch(/duration:\s*'10m'/);
    expect(LOAD_ACCOUNT_COUNT).toBe(180);
  });

  it('SPEC-1/AC-45 ngưỡng p95 không quá 2 giây trên thời gian request và có ngưỡng tỉ lệ lỗi', () => {
    expect(script).toMatch(/http_req_duration:\s*\['p\(95\)<=2000'\]/);
    expect(script).toMatch(/checks:\s*\['rate==1'\]|http_req_failed:/);
  });

  it('SPEC-1/AC-45 mỗi người dùng đăng nhập bằng tài khoản riêng của mình, qua POST /api/auth/login, đòi 200', () => {
    expect(script).toContain('/api/auth/login');
    expect(script).toContain('__VU');
    expect(script).toMatch(/status === 200/);
  });

  it('SPEC-1/AC-45 mật khẩu và miền địa chỉ lấy từ biến môi trường, không có mật khẩu viết sẵn trong kịch bản', () => {
    expect(script).toContain('__ENV.LOAD_PASSWORD');
    expect(script).toContain('__ENV.LOAD_DOMAIN');
    expect(script).not.toMatch(/password:\s*['"`][^'"`]/);
  });

  it('SPEC-1/AC-45 địa chỉ seed khớp mẫu kịch bản dùng, duy nhất cho cả 180 tài khoản', () => {
    const addresses = Array.from({ length: LOAD_ACCOUNT_COUNT }, (_, i) => loadAccountAddress(i + 1, 'staging.invalid'));
    expect(new Set(addresses).size).toBe(180);
    expect(addresses[0]).toBe('load-001@staging.invalid');
    expect(script).toContain('`load-${String(__VU).padStart(3, \'0\')}@${DOMAIN}`');
  });
});
