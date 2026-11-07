import { useSyncExternalStore } from 'react';

// PLAN-6/TK-24 (RZ-20), SPEC-5/R-18: lựa chọn ngôn ngữ và giao diện lưu trên trình duyệt, không lưu trên server.
export type Lang = 'vi' | 'en';
export type Theme = 'light' | 'dark' | 'system';
export interface Prefs {
  lang: Lang;
  theme: Theme;
}

export const PREFS_KEY = 'mailalias.prefs';
const DEFAULTS: Prefs = { lang: 'vi', theme: 'system' };

// SPEC-5/R-18: trình duyệt chặn lưu hay giá trị hỏng thì dùng mặc định Tiếng Việt và Theo hệ thống.
export function readPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>;
    return {
      lang: raw.lang === 'en' ? 'en' : 'vi',
      theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
    };
  } catch {
    return { ...DEFAULTS };
  }
}

// SPEC-5/R-18: `lang` của trang theo ngôn ngữ; Theo hệ thống thì bỏ data-theme để prefers-color-scheme trong tokens.css quyết,
// nên máy đổi sáng hay tối thì giao diện đổi ngay mà không cần nghe matchMedia.
function apply(prefs: Prefs) {
  const html = document.documentElement;
  html.lang = prefs.lang;
  if (prefs.theme === 'system') html.removeAttribute('data-theme');
  else html.setAttribute('data-theme', prefs.theme);
}

// Áp ngay khi tải module (main.tsx nạp trước khi dựng React) để trang không chớp sai màu.
let current = readPrefs();
apply(current);
const listeners = new Set<() => void>();
const update = (next: Prefs) => {
  current = next;
  apply(current);
  listeners.forEach((listener) => listener());
};

// SPEC-5/R-18: đổi ở một tab thì các tab khác của cùng trình duyệt áp theo.
window.addEventListener('storage', (event) => {
  if (event.key === PREFS_KEY || event.key === null) update(readPrefs());
});

export const preferencesStore = {
  get: () => current,
  // Áp ngay trong phiên kể cả khi lưu bị chặn (SPEC-5/R-18).
  set(patch: Partial<Prefs>) {
    const next = { ...current, ...patch };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // Trình duyệt chặn lưu: giữ lựa chọn trong bộ nhớ, không báo lỗi.
    }
    update(next);
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  // Đọc lại từ trình duyệt (khởi động và test).
  reset: () => update(readPrefs()),
};

export const usePreferences = () => useSyncExternalStore(preferencesStore.subscribe, preferencesStore.get);
