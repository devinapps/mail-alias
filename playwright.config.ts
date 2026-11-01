import { defineConfig, devices } from '@playwright/test';

const allBrowsers = process.env.E2E_ALL_BROWSERS === '1';
const baseURL = 'http://127.0.0.1:4173';

const desktop1280 = { width: 1280, height: 720 };
const mobile375 = { width: 375, height: 667 };

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL },
  webServer: {
    command: 'pnpm --filter @mail-alias/web build && pnpm --filter @mail-alias/web preview --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'w1280', use: { ...devices['Desktop Chrome'], viewport: desktop1280 } },
    // PLAN-6/TK-03: bề rộng 375 luôn chạy vì SPEC-5 kiểm giao diện ở cả hai bề rộng (SPEC-5/N-02).
    { name: 'w375', use: { ...devices['Desktop Chrome'], viewport: mobile375 } },
    ...(allBrowsers
      ? [
          { name: 'webkit-w1280', use: { ...devices['Desktop Safari'], viewport: desktop1280 } },
          { name: 'firefox-w1280', use: { ...devices['Desktop Firefox'], viewport: desktop1280 } },
        ]
      : []),
  ],
});
