import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'infra',
    include: ['tests/**/*.test.ts'],
    // Test workflow chạy thật đoạn `run` bằng bash; chạy chung nhiều tệp thì tranh CPU và vượt 5 giây mặc định.
    testTimeout: 30_000,
  },
});
