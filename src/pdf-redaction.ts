import { PDFDict, PDFDocument, PDFName, PDFSignature } from 'pdf-lib';
import type { PdfPreview } from './pdf-preview';
import { WorkspaceError } from './workspace-error';

export type Point = { x: number; y: number };
export type Region = { left: number; top: number; right: number; bottom: number };
export const redactionPageLimit = 50;

export function redactionRegion(first: Point, last: Point): Region {
  return {
    left: Math.min(first.x, last.x), top: Math.min(first.y, last.y),
    right: Math.max(first.x, last.x), bottom: Math.max(first.y, last.y),
  };
}

export async function checkRedactionSource(file: File, signal: AbortSignal) {
  if (file.size > 30 * 1024 * 1024) throw new WorkspaceError('redactLimit');
  const source = await PDFDocument.load(await file.arrayBuffer(), {
    updateMetadata: false, throwOnInvalidObject: true,
  });
  signal.throwIfAborted();
  const count = source.getPageCount();
  if (!count || count > redactionPageLimit) throw new WorkspaceError('redactLimit');
  const name = PDFName.of;
  const signature = name('Sig');
  const signed = source.context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFDict
    && (object.has(name('ByteRange')) || object.lookup(name('Type')) === signature || object.lookup(name('FT')) === signature));
  const form = source.catalog.lookupMaybe(name('AcroForm'), PDFDict);
  if (signed || source.catalog.has(name('Perms')) || form?.has(name('XFA'))
    || (form && source.getForm().getFields().some((field) => field instanceof PDFSignature))) {
    throw new WorkspaceError('redactUnsupported');
  }
  return count;
}

export async function buildRedactedPdf(
  renderer: PdfPreview, id: string, count: number, regions: ReadonlyMap<number, Region[]>,
  signal: AbortSignal, onProgress: (page: number) => void,
) {
  const output = await PDFDocument.create({ updateMetadata: false });
  const canvas = document.createElement('canvas');
  let imageBytes = 0;
  let pixels = 0;
  try {
    for (let index = 0; index < count; index++) {
      signal.throwIfAborted();
      onProgress(index + 1);
      const { width, height } = await renderer.draw(id, index, 0, canvas, { dpi: 144 }, signal, true);
      pixels += canvas.width * canvas.height;
      if (pixels > 160_000_000) throw new WorkspaceError('redactOutputLimit');
      const context = canvas.getContext('2d');
      if (!context) throw new WorkspaceError('imageCanvas');
      context.fillStyle = '#000';
      for (const region of regions.get(index) ?? []) {
        // Include fractional edge pixels and compensate for preview raster rounding.
        const x = Math.floor(region.left * canvas.width) - 2;
        const y = Math.floor(region.top * canvas.height) - 2;
        const right = Math.ceil(region.right * canvas.width) + 2;
        const bottom = Math.ceil(region.bottom * canvas.height) + 2;
        context.fillRect(x, y, right - x, bottom - y);
      }
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      signal.throwIfAborted();
      if (!png || png.type !== 'image/png') throw new WorkspaceError('imageEncoding');
      imageBytes += png.size;
      if (imageBytes > 60 * 1024 * 1024) throw new WorkspaceError('redactOutputLimit');
      const image = await output.embedPng(await png.arrayBuffer());
      await image.embed();
      output.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
    }
    signal.throwIfAborted();
    const bytes = await output.save();
    signal.throwIfAborted();
    return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  } finally {
    canvas.width = canvas.height = 1;
  }
}
