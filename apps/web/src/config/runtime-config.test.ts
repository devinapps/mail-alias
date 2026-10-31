import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRuntimeConfig, resetRuntimeConfig } from './runtime-config';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('cấu hình runtime của web (config.json)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    resetRuntimeConfig();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('SPEC-1/AC-25 đọc supportContactEmail từ /config.json mỗi lần tải trang, không từ mã: đổi tệp thì giá trị đổi theo', async () => {
    fetchMock.mockResolvedValueOnce(json({ apiUrl: 'https://app.example.test', supportContactEmail: 'it@example.test' }));
    expect(await loadRuntimeConfig()).toEqual({ supportContactEmail: 'it@example.test' });
    expect(fetchMock).toHaveBeenCalledWith('/config.json', expect.objectContaining({ cache: 'no-store' }));

    resetRuntimeConfig(); // tải lại trang
    fetchMock.mockResolvedValueOnce(json({ apiUrl: 'https://app.example.test', supportContactEmail: 'help@example.test' }));
    expect(await loadRuntimeConfig()).toEqual({ supportContactEmail: 'help@example.test' });
  });

  it('chỉ tải một lần trong một lần tải trang', async () => {
    fetchMock.mockResolvedValue(json({ supportContactEmail: 'it@example.test' }));
    await Promise.all([loadRuntimeConfig(), loadRuntimeConfig()]);
    await loadRuntimeConfig();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('thiếu tệp, lỗi mạng hay JSON sai thì không có địa chỉ và lần sau thử lại', async () => {
    for (const bad of [() => Promise.resolve(new Response('<html>', { status: 200 })), () => Promise.resolve(json({}, 404)), () => Promise.reject(new TypeError('x'))]) {
      fetchMock.mockImplementationOnce(bad);
      expect(await loadRuntimeConfig()).toEqual({ supportContactEmail: undefined });
    }
    fetchMock.mockResolvedValueOnce(json({ supportContactEmail: 'it@example.test' }));
    expect(await loadRuntimeConfig()).toEqual({ supportContactEmail: 'it@example.test' });
  });

  it('địa chỉ không đúng dạng (thêm tham số mailto, sai kiểu) bị bỏ: không có link thay vì link có thể thêm người nhận', async () => {
    for (const value of ['a@b.test?subject=x&cc=y@z.test', 'a@b.test,c@d.test', 'a b@c.test', 'khong-co-a-cong', 7]) {
      resetRuntimeConfig();
      fetchMock.mockResolvedValueOnce(json({ supportContactEmail: value }));
      expect(await loadRuntimeConfig()).toEqual({ supportContactEmail: undefined });
    }
  });
});
