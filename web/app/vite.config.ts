// Vite (ADR-027, MOD-WEB-20). Dev: proxy /api tới web/api cổng 8080. Build không nhúng biến môi trường nào (FR-WEB-46).
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  envPrefix: 'GS_PUBLIC_',
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080' } },
  build: { sourcemap: false, target: 'es2023' },
});
