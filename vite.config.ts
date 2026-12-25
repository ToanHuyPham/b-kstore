/// <reference types="vitest/config" />
import { realpathSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// node_modules là junction ra ngoài OneDrive (scripts/npm.ps1), nên phải cho Vite đọc chỗ thật của nó.
const nodeModules = realpathSync('node_modules');

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: ['.', nodeModules] },
  },
  build: {
    target: 'es2022',
    // light-dark() giữ nguyên trong CSS: WebView2 có sẵn từ bản 123.
    cssTarget: 'chrome123',
    // Không nhét font hay ảnh vào CSS dạng data:, vì CSP chỉ cho nạp từ chính app ('self').
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
