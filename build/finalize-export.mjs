import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Next emits inline bootstrap scripts. Serve them as local files so the static
// site can hydrate with its existing CSP and without allowing inline scripts.
const root = 'out';
const scripts = '_next/static/bootstrap';
await mkdir(join(root, scripts), { recursive: true });
const files = await readdir(root, { recursive: true });
for (const file of files.filter((path) => path.endsWith('.html'))) {
  const path = join(root, file);
  const html = await readFile(path, 'utf8');
  const extracted = new Map();
  const rewritten = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (tag, attributes, source) => {
    if (!source.trim() || /\b(?:src\s*=|type\s*=\s*["']application\/ld\+json)/i.test(attributes)) return tag;
    const hash = createHash('sha256').update(source).digest('hex').slice(0, 24);
    extracted.set(hash, source);
    return `<script${attributes} src="/${scripts}/${hash}.js"></script>`;
  });
  await Promise.all([...extracted].map(([hash, source]) => writeFile(join(root, scripts, `${hash}.js`), source)));
  if (rewritten !== html) await writeFile(path, rewritten);
}

const pdfNotices = [
  'pdfjs-dist/LICENSE', 'pdfjs-dist/cmaps/LICENSE', 'pdfjs-dist/standard_fonts/LICENSE_FOXIT',
  'pdfjs-dist/standard_fonts/LICENSE_LIBERATION', 'pdfjs-dist/wasm/LICENSE_JBIG2', 'pdfjs-dist/wasm/LICENSE_OPENJPEG',
  'pdfjs-dist/wasm/LICENSE_PDFJS_JBIG2', 'pdfjs-dist/wasm/LICENSE_PDFJS_OPENJPEG', 'pdf-lib/LICENSE.md',
  '@pdf-lib/standard-fonts/LICENSE.md', '@pdf-lib/upng/LICENSE', 'pako/LICENSE', 'tslib/LICENSE.txt',
  'fflate/LICENSE', '@arshad-shah/qpdf-wasm/LICENSE', '@arshad-shah/qpdf-wasm/THIRD_PARTY_LICENSES',
  '@signpdf/placeholder-pdf-lib/LICENSE', '@signpdf/signer-p12/LICENSE', '@signpdf/utils/LICENSE',
  'node-forge/LICENSE', 'buffer/LICENSE', 'base64-js/LICENSE', 'ieee754/LICENSE',
];
const appNotices = [
  'next/license.md', 'react/LICENSE', 'react-dom/LICENSE', 'scheduler/LICENSE',
  '@dnd-kit/core/LICENSE', '@dnd-kit/sortable/LICENSE', '@dnd-kit/utilities/LICENSE',
  '@dnd-kit/accessibility/LICENSE', 'lucide-react/LICENSE',
];

async function writeNotices(file, notices) {
  const sources = await Promise.all(notices.map(async (path) => `${path}\n\n${await readFile(join('node_modules', path), 'utf8')}`));
  await writeFile(join(root, file), sources.join('\n\n'));
}

await Promise.all([
  writeNotices('pdf-asset-licenses.txt', pdfNotices),
  writeNotices('third-party-licenses.md', [...appNotices, ...pdfNotices]),
]);
