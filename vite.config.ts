import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { localizedPages } from './build/localized-pages.ts';
import vercel from './vercel.json' with { type: 'json' };

export default defineConfig({
  worker: { format: 'es' },
  build: {
    license: { fileName: 'third-party-licenses.md' },
    rolldownOptions: {
      input: [
        fileURLToPath(new URL('./index.html', import.meta.url)),
        fileURLToPath(new URL('./vi/index.html', import.meta.url)),
      ],
    },
  },
  plugins: [localizedPages(), {
    name: 'pdf-distribution-notices',
    apply: 'build',
    generateBundle() {
      const paths = [
        'pdfjs-dist/LICENSE',
        'pdfjs-dist/cmaps/LICENSE',
        'pdfjs-dist/standard_fonts/LICENSE_FOXIT',
        'pdfjs-dist/standard_fonts/LICENSE_LIBERATION',
        'pdfjs-dist/wasm/LICENSE_JBIG2',
        'pdfjs-dist/wasm/LICENSE_OPENJPEG',
        'pdfjs-dist/wasm/LICENSE_PDFJS_JBIG2',
        'pdfjs-dist/wasm/LICENSE_PDFJS_OPENJPEG',
        'pdf-lib/LICENSE.md',
        '@pdf-lib/standard-fonts/LICENSE.md',
        '@pdf-lib/upng/LICENSE',
        'pako/LICENSE',
        'tslib/LICENSE.txt',
        'fflate/LICENSE',
        '@arshad-shah/qpdf-wasm/LICENSE',
        '@arshad-shah/qpdf-wasm/THIRD_PARTY_LICENSES',
        '@signpdf/placeholder-pdf-lib/LICENSE',
        '@signpdf/signer-p12/LICENSE',
        '@signpdf/utils/LICENSE',
        'node-forge/LICENSE',
        'buffer/LICENSE',
        'base64-js/LICENSE',
        'ieee754/LICENSE',
      ];
      const source = paths.map((path) =>
        `${path}\n\n${readFileSync(new URL(`./node_modules/${path}`, import.meta.url), 'utf8')}`,
      ).join('\n\n');
      this.emitFile({ type: 'asset', fileName: 'pdf-asset-licenses.txt', source });
    },
  }],
  preview: {
    headers: Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value])),
  },
});
