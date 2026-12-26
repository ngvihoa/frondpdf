import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const output = 'src/generated';
await mkdir(output, { recursive: true });

const workers = {
  preview: 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
  export: 'src/export-worker.ts',
  password: 'src/pdf-password-worker.ts',
  sign: 'src/pdf-sign-worker.ts',
};

await Promise.all(Object.entries(workers).map(async ([name, entry]) => {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2023',
    platform: 'browser',
    external: ['module'],
    loader: { '.wasm': 'binary' },
    legalComments: 'inline',
    minify: true,
  });
  await writeFile(`${output}/${name}-worker.js`, `export default ${JSON.stringify(outputFiles[0].text)};\n`);
}));

const pdfjs = 'node_modules/pdfjs-dist';
const pdfFiles = [
  ...(await readdir(`${pdfjs}/cmaps`)).filter((name) => name.endsWith('.bcmap')).map((name) => `cmaps/${name}`),
  ...(await readdir(`${pdfjs}/standard_fonts`)).filter((name) => /\.(pfb|ttf)$/.test(name)).map((name) => `standard_fonts/${name}`),
  'wasm/jbig2.wasm',
  'wasm/openjpeg.wasm',
];
const assets = await Promise.all(pdfFiles.map(async (path) => [
  path.split('/').at(-1), (await readFile(`${pdfjs}/${path}`)).toString('base64'),
]));
await writeFile(`${output}/pdf-assets.js`, `export default ${JSON.stringify(Object.fromEntries(assets))};\n`);
