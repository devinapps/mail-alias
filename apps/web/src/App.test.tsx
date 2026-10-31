import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { strings } from './i18n/vi';
import { sessionStore } from './auth/session-store';

describe('khởi động web', () => {
  beforeEach(() => {
    sessionStore.reset();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('App render trong jsdom và, chưa có phiên, hiện trang đăng nhập', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<App />);
    });
    expect(container.textContent).toContain(strings.login.title);
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
