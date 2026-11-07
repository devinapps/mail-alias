import { preferencesStore, usePreferences, type Lang } from '../ui/preferences';
import { strings as en } from './en';
import { strings as vi, type Strings } from './vi';

export type { Strings };

// PLAN-6/TK-25, RZ-20, SPEC-5/R-18: chọn vi.ts hay en.ts theo `lang` của ui/preferences.ts.
const byLang: Record<Lang, Strings> = { vi, en };

export const currentLang = (): Lang => preferencesStore.get().lang;

// Ngoài component (hàm trạng thái, lỗi có mã): chữ của ngôn ngữ đang chọn lúc gọi.
export const currentStrings = (): Strings => byLang[currentLang()];

// Trong component: đăng ký theo kho lựa chọn nên đổi ngôn ngữ thì component vẽ lại ngay, không tải lại trang và không mất state.
export const useStrings = (): Strings => byLang[usePreferences().lang];

// Hằng `*Strings` cũ của từng màn hình: mỗi lần đọc trả chữ của ngôn ngữ đang chọn.
export function liveStrings<T extends object>(pick: (strings: Strings) => T): T {
  return new Proxy({} as T, {
    get: (_target, key) => Reflect.get(pick(currentStrings()), key),
    has: (_target, key) => Reflect.has(pick(currentStrings()), key),
    ownKeys: () => Reflect.ownKeys(pick(currentStrings())),
    getOwnPropertyDescriptor: (_target, key) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(pick(currentStrings()), key);
      return descriptor && { ...descriptor, configurable: true };
    },
  });
}
