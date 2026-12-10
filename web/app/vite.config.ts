// Vite (ADR-027, MOD-WEB-20). Dev: proxy /api, /engine, /m, /p, /play (link chơi thử, T-0096) tới web/api cổng 8080; gửi COOP/COEP như máy chủ thật để khung
// xem trước chạy được player Unity đa luồng (ADR-038). Build không nhúng biến môi trường nào (FR-WEB-46).
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = 'http://localhost:8080';
const coi = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig({
  plugins: [react()],
  envPrefix: 'GS_PUBLIC_',
  server: { port: 5173, headers: coi, proxy: { '/api': api, '/engine': api, '/m/': api, '/p/': api, '/play/': api } },
  preview: { headers: coi },
  build: { sourcemap: false, target: 'es2023' },
});
