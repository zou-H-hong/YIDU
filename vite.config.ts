import {webReader} from './tools/web-reader.mjs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';

export default defineConfig({
  build: { license: { fileName: 'THIRD-PARTY.md' } },
  plugins: [react(),webReader, {
    name: 'pdf-reader-assets',
    apply: 'build',
    // PDF.js 按文件名查找中文字符映射表和标准字体，保持原名并随应用分发。
    generateBundle() {
      for (const folder of ['cmaps', 'standard_fonts']) {
        const directory = new URL('./node_modules/pdfjs-dist/' + folder + '/', import.meta.url);
        for (const name of readdirSync(directory)) {
          this.emitFile({ type: 'asset', fileName: 'pdfjs/' + folder + '/' + name,
            source: readFileSync(new URL(name, directory)) });
        }
      }
    },
  }],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
