import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFS_KEY, preferencesStore, readPrefs } from './preferences';

// PLAN-6/TK-24, SPEC-5/R-18: kho lựa chọn ngôn ngữ và giao diện trên trình duyệt.
describe('kho lựa chọn giao diện', () => {
  const html = document.documentElement;
  beforeEach(() => {
    localStorage.clear();
    preferencesStore.reset();
  });
  afterEach(() => vi.restoreAllMocks());

  it('SPEC-5/AC-61 chưa lưu gì: Tiếng Việt và Theo hệ thống; lang vi, không có data-theme', () => {
    expect(readPrefs()).toEqual({ lang: 'vi', theme: 'system' });
    expect(preferencesStore.get()).toEqual({ lang: 'vi', theme: 'system' });
    expect(html.lang).toBe('vi');
    expect(html.hasAttribute('data-theme')).toBe(false);
  });

  it('SPEC-5/AC-66 chọn Sáng: lưu và data-theme light; chọn Theo hệ thống thì bỏ data-theme ngay', () => {
    preferencesStore.set({ theme: 'light' });
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(readPrefs().theme).toBe('light');
    preferencesStore.set({ theme: 'system' });
    expect(html.hasAttribute('data-theme')).toBe(false);
  });

  it('SPEC-5/AC-68 localStorage bị chặn: chọn English rồi Tối vẫn áp trong phiên, không lỗi; đọc lại về mặc định', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => preferencesStore.set({ lang: 'en' })).not.toThrow();
    preferencesStore.set({ theme: 'dark' });
    expect(preferencesStore.get()).toEqual({ lang: 'en', theme: 'dark' });
    expect(html.lang).toBe('en');
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(readPrefs()).toEqual({ lang: 'vi', theme: 'system' });
  });

  it('SPEC-5/AC-77 chọn English rồi Tiếng Việt: lang lần lượt en rồi vi', () => {
    preferencesStore.set({ lang: 'en' });
    expect(html.lang).toBe('en');
    preferencesStore.set({ lang: 'vi' });
    expect(html.lang).toBe('vi');
  });

  it('SPEC-5/R-18 tab khác đổi: sự kiện storage áp lựa chọn mới', () => {
    const seen = vi.fn();
    const off = preferencesStore.subscribe(seen);
    localStorage.setItem(PREFS_KEY, JSON.stringify({ lang: 'en', theme: 'dark' }));
    window.dispatchEvent(new StorageEvent('storage', { key: PREFS_KEY }));
    off();
    expect(preferencesStore.get()).toEqual({ lang: 'en', theme: 'dark' });
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(seen).toHaveBeenCalled();
  });

  it('SPEC-5/R-18 giá trị lưu hỏng thì dùng mặc định', () => {
    localStorage.setItem(PREFS_KEY, '{"lang":"fr","theme":7');
    expect(readPrefs()).toEqual({ lang: 'vi', theme: 'system' });
  });
});
