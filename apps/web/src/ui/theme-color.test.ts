import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preferencesStore, PREFS_KEY } from './preferences';
import { startThemeColor, themeColorFor } from './theme-color';

// PLAN-11/TK-03, SPEC-12/R-04: thẻ meta theme-color theo giao diện đang áp dụng và route.
const meta = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!;

// matchMedia giả: máy tối hay sáng, và bắn sự kiện change khi máy đổi.
function fakeMedia(initialDark: boolean) {
  let dark = initialDark;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('dark') ? dark : !dark;
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return (next: boolean) => {
    dark = next;
    listeners.forEach((fn) => fn());
  };
}

function fakeRouter(pathname: string) {
  const listeners = new Set<() => void>();
  const router = {
    state: { location: { pathname } },
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return { router, go: (next: string) => { router.state.location.pathname = next; listeners.forEach((fn) => fn()); } };
}

describe('themeColorFor (SPEC-12/R-04)', () => {
  it('/login lấy màu page: #fbf7f2 khi Sáng, #191614 khi Tối', () => {
    expect(themeColorFor(false, '/login')).toBe('#fbf7f2');
    expect(themeColorFor(true, '/login')).toBe('#191614');
  });

  it('SPEC-12/AC-11 /login/ (gạch cuối) và /Login (hoa thường) vẫn là trang đăng nhập nên lấy màu page, như router', () => {
    for (const path of ['/login/', '/Login', '/LOGIN/']) {
      expect(themeColorFor(false, path), path).toBe('#fbf7f2');
      expect(themeColorFor(true, path), path).toBe('#191614');
    }
  });

  it('route khác, kể cả /change-password và /inbox, lấy màu surface: #ffffff khi Sáng, #232019 khi Tối', () => {
    for (const path of ['/inbox', '/change-password', '/calendar', '/drive', '/admin/accounts', '/security-history', '/login/x']) {
      expect(themeColorFor(false, path), path).toBe('#ffffff');
      expect(themeColorFor(true, path), path).toBe('#232019');
    }
  });
});

describe('startThemeColor (SPEC-12/R-04)', () => {
  let stop = () => undefined as void;
  beforeEach(() => {
    localStorage.clear();
    preferencesStore.reset();
    document.head.innerHTML = '<meta name="theme-color" content="#fbf7f2">';
  });
  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    localStorage.clear();
    preferencesStore.reset();
  });

  it('SPEC-12/AC-05 máy Sáng, Theo hệ thống, /inbox: #ffffff', () => {
    fakeMedia(false);
    stop = startThemeColor(fakeRouter('/inbox').router);
    expect(meta().content).toBe('#ffffff');
  });

  it('SPEC-12/AC-06 chọn Tối rồi Sáng trong app khi máy Sáng: #232019 rồi #ffffff, không tải lại trang', () => {
    fakeMedia(false);
    stop = startThemeColor(fakeRouter('/inbox').router);
    preferencesStore.set({ theme: 'dark' });
    expect(meta().content).toBe('#232019');
    preferencesStore.set({ theme: 'light' });
    expect(meta().content).toBe('#ffffff');
  });

  it('SPEC-12/AC-07 máy Tối, lựa chọn đã lưu là Sáng: #ffffff', () => {
    fakeMedia(true);
    localStorage.setItem(PREFS_KEY, JSON.stringify({ lang: 'vi', theme: 'light' }));
    preferencesStore.reset();
    stop = startThemeColor(fakeRouter('/inbox').router);
    expect(meta().content).toBe('#ffffff');
  });

  it('SPEC-12/AC-08 máy Tối, Theo hệ thống: #232019', () => {
    fakeMedia(true);
    stop = startThemeColor(fakeRouter('/inbox').router);
    expect(meta().content).toBe('#232019');
  });

  it('SPEC-12/AC-09 Theo hệ thống, máy đổi Tối rồi Sáng khi app đang mở: #232019 rồi #ffffff', () => {
    const setDark = fakeMedia(false);
    stop = startThemeColor(fakeRouter('/inbox').router);
    setDark(true);
    expect(meta().content).toBe('#232019');
    setDark(false);
    expect(meta().content).toBe('#ffffff');
  });

  it('máy đổi Sáng/Tối khi lựa chọn trong app là Sáng thì theme-color không đổi (R-04: theo giao diện đang áp dụng)', () => {
    const setDark = fakeMedia(false);
    preferencesStore.set({ theme: 'light' });
    stop = startThemeColor(fakeRouter('/inbox').router);
    setDark(true);
    expect(meta().content).toBe('#ffffff');
  });

  it('SPEC-12/AC-11, AC-12 /login lấy màu page; chuyển route trong app (không tải lại) thì đổi theo route', () => {
    const setDark = fakeMedia(false);
    const { router, go } = fakeRouter('/login');
    stop = startThemeColor(router);
    expect(meta().content).toBe('#fbf7f2');
    go('/change-password');
    expect(meta().content).toBe('#ffffff');
    go('/login');
    expect(meta().content).toBe('#fbf7f2');
    setDark(true);
    expect(meta().content).toBe('#191614');
  });

  it('chưa có thẻ trong <head> thì tạo đúng một thẻ', () => {
    document.head.innerHTML = '';
    fakeMedia(false);
    stop = startThemeColor(fakeRouter('/inbox').router);
    expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
    expect(meta().content).toBe('#ffffff');
  });

  it('trình duyệt không có matchMedia thì coi như máy Sáng, không lỗi', () => {
    vi.stubGlobal('matchMedia', undefined);
    stop = startThemeColor(fakeRouter('/inbox').router);
    expect(meta().content).toBe('#ffffff');
  });

  it('hàm trả về gỡ mọi lắng nghe: sau đó đổi lựa chọn không còn ghi thẻ', () => {
    fakeMedia(false);
    stop = startThemeColor(fakeRouter('/inbox').router);
    stop();
    preferencesStore.set({ theme: 'dark' });
    expect(meta().content).toBe('#ffffff');
  });
});
