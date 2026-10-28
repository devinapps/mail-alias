import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('khởi động web', () => {
  it('App render trong jsdom', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<App />);
    });
    expect(container.textContent).toContain('Mail Alias');
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
