/// <reference types="vitest/config" />
import { createReadStream, existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// node_modules là junction ra ngoài OneDrive (scripts/npm.ps1), nên phải cho Vite đọc chỗ thật của nó.
const nodeModules = realpathSync('node_modules');

/** Chép dữ liệu đi kèm pdf.js vào `pdfjs/`, kèm giấy phép. Không có thì PDF scan dạng JBIG2, JPEG 2000 không hiện hình. */
function pdfjsFiles(): Plugin {
  const from = join(nodeModules, 'pdfjs-dist');
  return {
    name: 'pdfjs-files',
    generateBundle() {
      for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        for (const file of readdirSync(join(from, dir))) {
          // quickjs chỉ để chạy script trong PDF, app không cho chạy. Font chuẩn thì Windows có sẵn, trừ Symbol và Dingbats.
          // Linux thì mỗi máy một bộ font, nên mang theo đủ.
          if (/quickjs/i.test(file) || (process.platform === 'win32' && /^(Liberation|Foxit(?!Symbol|Dingbats))/.test(file))) continue;
          this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${file}`, source: readFileSync(join(from, dir, file)) });
        }
      }
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const file = join(from, new URL(req.url ?? '/', 'http://x').pathname);
        if (file.startsWith(from) && existsSync(file)) createReadStream(file).pipe(res);
        else next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfjsFiles()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: ['.', nodeModules] },
  },
  build: {
    target: 'es2022',
    // light-dark() giữ nguyên trong CSS: WebView2 có sẵn từ bản 123, WebKitGTK từ bản 2.44 (Safari 17.5).
    cssTarget: ['chrome123', 'safari17.5'],
    // Không nhét font hay ảnh vào CSS dạng data:, vì CSP chỉ cho nạp từ chính app ('self').
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'happy-dom',
    // Test trên máy nào cũng thấy chữ của bản Windows. Chữ của bản Linux có test riêng ở system.test.ts.
    environmentOptions: { happyDOM: { settings: { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } } } },
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
