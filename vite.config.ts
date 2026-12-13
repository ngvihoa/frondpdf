import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import vercel from './vercel.json' with { type: 'json' };

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { license: true },
  plugins: [{
    name: 'pdf-asset-notices',
    apply: 'build',
    generateBundle() {
      const paths = [
        'LICENSE', 'cmaps/LICENSE', 'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION',
        'wasm/LICENSE_JBIG2', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_JBIG2', 'wasm/LICENSE_PDFJS_OPENJPEG',
      ];
      const source = paths.map((path) =>
        `pdfjs-dist/${path}\n\n${readFileSync(new URL(`./node_modules/pdfjs-dist/${path}`, import.meta.url), 'utf8')}`,
      ).join('\n\n');
      this.emitFile({ type: 'asset', fileName: 'pdf-asset-licenses.txt', source });
    },
  }],
  preview: {
    headers: Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value])),
  },
});
