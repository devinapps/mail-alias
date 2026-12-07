import { Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useStrings } from '../i18n';
import { IconButton } from './IconButton';
import { preferencesStore, usePreferences } from './preferences';

const DARK = '(prefers-color-scheme: dark)';
const subscribeSystem = (listener: () => void) => {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(DARK);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};
const systemDark = () => typeof window.matchMedia === 'function' && window.matchMedia(DARK).matches;

// SPEC-5/R-17 (RZ-24): đổi giữa Sáng và Tối; đang "Theo hệ thống" thì lật theo giá trị hiệu lực và ghi lựa chọn cố định (cùng khóa `theme` với nhóm "Giao diện" của menu tài khoản).
export function ThemeToggle() {
  const { theme } = usePreferences();
  const machineDark = useSyncExternalStore(subscribeSystem, systemDark);
  const label = useStrings().preferences.themeToggle;
  const dark = theme === 'system' ? machineDark : theme === 'dark';
  const Icon = dark ? Sun : Moon;
  return <IconButton label={label} aria-pressed={dark} icon={<Icon size={18} aria-hidden="true" />} onClick={() => preferencesStore.set({ theme: dark ? 'light' : 'dark' })} />;
}
