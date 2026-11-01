import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: false,
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2023',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        keepClassNames: true,
      },
    }),
  ],
  test: {
    name: 'api',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['test/support/global-postgres.ts'],
    setupFiles: ['test/support/pool-errors.ts'],
    // Gần 200 tệp, mỗi tệp dựng harness, chạy song song trên máy dùng chung: mặc định 10 giây cho hook và 5 giây cho test đỏ ngẫu nhiên khi tải cao.
    hookTimeout: 30_000,
    testTimeout: 15_000,
  },
});
