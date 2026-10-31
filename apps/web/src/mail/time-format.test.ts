import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMPANY_TIMEZONE, loadCompanyTimezone, resetCompanyTimezone } from './company-config';
import { formatMailTime } from './time-format';

const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
// Giờ Việt Nam là UTC+7 quanh năm: 10:00 giờ Việt Nam = 03:00 UTC.
const vn = (iso: string) => new Date(`${iso}+07:00`);

describe('formatMailTime', () => {
  const originalTz = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = 'UTC'; // trình duyệt đặt UTC; kết quả không được lấy múi giờ của máy chạy
  });
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('SPEC-3/AC-64: trình duyệt UTC, thư 06:00 ngày 26/10 giờ Việt Nam hiện 26/10 (không phải 25/10), thư 10:01 hiện "23 giờ trước"', () => {
    const now = vn('2026-10-27T10:00:00');
    expect(new Date().getTimezoneOffset()).toBe(0);
    expect(formatMailTime('2026-10-26T10:01:00+07:00', now, COMPANY_TZ)).toBe('23 giờ trước');
    // 06:00 giờ Việt Nam là 23:00 ngày 25/10 UTC
    expect(formatMailTime('2026-10-25T23:00:00Z', now, COMPANY_TZ)).toBe('26/10');
  });

  it('SPEC-3/AC-93: 09:59:01 vừa xong, 09:59:00 1 phút trước, 09:00:01 59 phút trước, 09:00:00 1 giờ trước, 26/10, 15/12/2025', () => {
    const now = vn('2026-10-27T10:00:00');
    const shown = [
      '2026-10-27T09:59:01+07:00',
      '2026-10-27T09:59:00+07:00',
      '2026-10-27T09:00:01+07:00',
      '2026-10-27T09:00:00+07:00',
      '2026-10-26T05:00:00+07:00',
      '2025-12-15T09:00:00+07:00',
    ].map((iso) => formatMailTime(iso, now, COMPANY_TZ));
    expect(shown).toEqual(['vừa xong', '1 phút trước', '59 phút trước', '1 giờ trước', '26/10', '15/12/2025']);
  });

  it('SPEC-3/AC-93: múi giờ lấy từ tham số công ty, không cố định Việt Nam', () => {
    // 23:00 UTC ngày 25/10 là 19:00 ngày 25/10 ở New York (UTC-4 mùa hè Mỹ)
    expect(formatMailTime('2026-10-25T23:00:00Z', new Date('2026-10-27T15:00:00Z'), 'America/New_York')).toBe('25/10');
  });

  it('SPEC-3/AC-93: đúng 24 giờ trở lên hiện ngày; năm khác chỉ tính theo năm của múi giờ công ty', () => {
    const now = vn('2026-10-27T10:00:00');
    expect(formatMailTime('2026-10-26T10:00:00+07:00', now, COMPANY_TZ)).toBe('26/10');
    // 01/01/2026 00:30 giờ Việt Nam là 31/12/2025 UTC: vẫn cùng năm 2026 với "bây giờ" theo giờ công ty
    expect(formatMailTime('2025-12-31T17:30:00Z', now, COMPANY_TZ)).toBe('01/01');
  });
});

describe('formatMailTime với iso không hợp lệ', () => {
  it('SPEC-3/AC-93 phụ: iso không hợp lệ trả chuỗi rỗng, không ném (hành vi phụ ngoài AC, không làm hỏng cả danh sách)', () => {
    const now = vn('2026-10-27T10:00:00');
    for (const iso of ['', 'không phải ngày', '2026-13-45T99:99:99Z']) {
      expect(() => formatMailTime(iso, now, COMPANY_TZ), JSON.stringify(iso)).not.toThrow();
      expect(formatMailTime(iso, now, COMPANY_TZ), JSON.stringify(iso)).toBe('');
    }
  });
});

describe('loadCompanyTimezone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetCompanyTimezone();
  });

  function serve(body: unknown, ok = true) {
    const fetchMock = vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(body) });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('SPEC-3/AC-64: đọc khóa companyTimezone của /config.json do web-static sinh', async () => {
    const fetchMock = serve({ apiUrl: 'https://app.example.invalid', companyTimezone: 'America/New_York' });
    await expect(loadCompanyTimezone()).resolves.toBe('America/New_York');
    expect(fetchMock).toHaveBeenCalledWith('/config.json', { cache: 'no-store' });
  });

  it('SPEC-3/AC-64: thiếu khóa, giá trị không phải múi giờ hợp lệ hay config.json lỗi thì dùng Asia/Ho_Chi_Minh (quyết định của owner: GMT+7)', async () => {
    expect(DEFAULT_COMPANY_TIMEZONE).toBe('Asia/Ho_Chi_Minh');
    for (const body of [{}, { companyTimezone: 'Khong/Co' }, { companyTimezone: 7 }]) {
      resetCompanyTimezone();
      serve(body);
      await expect(loadCompanyTimezone()).resolves.toBe('Asia/Ho_Chi_Minh');
    }
    resetCompanyTimezone();
    serve({}, false);
    await expect(loadCompanyTimezone()).resolves.toBe('Asia/Ho_Chi_Minh');
    resetCompanyTimezone();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('mạng lỗi')));
    await expect(loadCompanyTimezone()).resolves.toBe('Asia/Ho_Chi_Minh');
  });

  it('SPEC-3/AC-64: lần tải thành công được nhớ, lần lỗi không được nhớ để lần sau thử lại', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('mạng lỗi')).mockResolvedValue({ ok: true, json: () => Promise.resolve({ companyTimezone: 'Asia/Tokyo' }) });
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadCompanyTimezone()).resolves.toBe('Asia/Ho_Chi_Minh');
    await expect(loadCompanyTimezone()).resolves.toBe('Asia/Tokyo');
    await expect(loadCompanyTimezone()).resolves.toBe('Asia/Tokyo');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
