import { matchPath } from 'react-router';
import { preferencesStore } from './preferences';

// PLAN-11/TK-03 (CMP-04, RZ-04), SPEC-12/R-04: thẻ meta theme-color theo giao diện đang áp dụng (SPEC-5/R-18) và route.
// /login là màn duy nhất không có thanh trên nên lấy màu page; mọi route khác có thanh trên nên lấy màu surface.
const PAGE = { light: '#fbf7f2', dark: '#191614' } as const;
const SURFACE = { light: '#ffffff', dark: '#232019' } as const;

// matchPath khớp như router: /login/ và /Login cũng là trang đăng nhập.
const isLogin = (pathname: string) => matchPath({ path: '/login', end: true }, pathname) !== null;

export const themeColorFor = (dark: boolean, pathname: string): string => (isLogin(pathname) ? PAGE : SURFACE)[dark ? 'dark' : 'light'];

interface RouterLike {
  state: { location: { pathname: string } };
  subscribe(listener: () => void): () => void;
}

const darkQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : undefined);

// Giao diện đang áp dụng: lựa chọn Sáng hay Tối trong app thắng máy; Theo hệ thống thì theo máy.
function isDark(): boolean {
  const { theme } = preferencesStore.get();
  return theme === 'system' ? (darkQuery()?.matches ?? false) : theme === 'dark';
}

function themeColorMeta(): HTMLMetaElement {
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  return meta;
}

// Ghi thẻ ngay, rồi ghi lại khi lựa chọn trong app đổi, máy đổi Sáng/Tối hoặc route đổi. Trả về hàm gỡ mọi lắng nghe.
export function startThemeColor(router: RouterLike): () => void {
  const update = () => {
    themeColorMeta().content = themeColorFor(isDark(), router.state.location.pathname);
  };
  update();
  const query = darkQuery();
  query?.addEventListener('change', update);
  const stopPrefs = preferencesStore.subscribe(update);
  const stopRouter = router.subscribe(update);
  return () => {
    query?.removeEventListener('change', update);
    stopPrefs();
    stopRouter();
  };
}
