import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist' },
  // Chỉ cho `vite` (dev): /api đi tới api chạy local (pnpm local:api), nên trình duyệt thấy cùng một origin như khi có Caddy.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4310' } },
});
