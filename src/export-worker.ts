import { zipSync } from 'fflate';
import { degrees, PDFDocument, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type { PageRef, SourceFile } from './pages';
import type { ErrorCode } from './locale';
import { WorkspaceError } from './workspace-error';
import { imagePresets, imageRasterSize, layoutImage, paintImage, type ImageLayoutOptions, type ImageQuality } from './image-layout';
import { placePageNumber, type PageNumber } from './page-numbering';
import { displayedPageSpace } from './pdf-page-space';
import { placeWatermark, type WatermarkExport } from './watermark';
import { compressPdf } from './pdf-compression';
import type { CompressionPreset, CompressionResult } from './compression-options';

export interface PdfExportRequest {
  groups: PageRef[][];
  sources: SourceFile[];
  imageLayout: ImageLayoutOptions;
  imageQuality: ImageQuality;
  name: string;
  zip: boolean;
  pageNumbers?: (PageNumber | undefined)[];
  watermark?: WatermarkExport;
}

export type ExportRequest = PdfExportRequest | { images: File[] } | { compress: File; preset: CompressionPreset };

export type ExportResponse =
  | { type: 'progress'; completed: number; total: number }
  | { type: 'complete'; blob: Blob; compression?: CompressionResult }
  | { type: 'error'; code: ErrorCode };

const IMAGE_PIXEL_LIMIT = 32_000_000;

function isOpaque(context: OffscreenCanvasRenderingContext2D, width: number, height: number) {
  // Scan in strips so a large image does not need another full-size pixel buffer.
  for (let y = 0; y < height; y += 128) {
    const { data } = context.getImageData(0, y, width, Math.min(128, height - y));
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return false;
  }
  return true;
}

async function addImage(output: PDFDocument, source: SourceFile, angle: number, options: ImageLayoutOptions, quality: ImageQuality) {
  const bitmap = await createImageBitmap(source.file, { imageOrientation: 'from-image' });
  try {
    if (bitmap.width * bitmap.height > IMAGE_PIXEL_LIMIT) throw new WorkspaceError('imageLimit');
    const layout = layoutImage(bitmap, angle, options);
    const { visible } = layout;
    const { width, height } = imageRasterSize(layout, options, quality);
    const canvas = new OffscreenCanvas(width, height);
    const checkTransparency = source.kind !== 'jpeg' && quality !== 'full';
    const context = canvas.getContext('2d', { willReadFrequently: checkTransparency });
    if (!context) throw new WorkspaceError('imageCanvas');
    context.scale(width / visible.width, height / visible.height);
    context.translate(-visible.x, -visible.y);
    paintImage(context, bitmap, angle, layout.image);

    const jpeg = source.kind === 'jpeg' || (checkTransparency && isOpaque(context, width, height));
    const type = jpeg ? 'image/jpeg' : 'image/png';
    const blob = await canvas.convertToBlob({ type, quality: imagePresets[quality].jpeg });
    const bytes = await blob.arrayBuffer();
    const image = blob.type === 'image/jpeg' ? await output.embedJpg(bytes) : await output.embedPng(bytes);
    const page = output.addPage([layout.page.width, layout.page.height]);
    page.drawImage(image, {
      ...visible,
      y: layout.page.height - visible.y - visible.height,
    });
    return page;
  } finally {
    bitmap.close();
  }
}

function stampPageNumber(page: PDFPage, font: PDFFont, number: PageNumber) {
  const space = displayedPageSpace(page);
  const { x, y, size } = placePageNumber(number, space.width, space.height);
  page.drawText(number.label, { font, size, ...space.toPage(x, y), rotate: degrees(space.angle) });
}

self.onmessage = async ({ data }: MessageEvent<ExportRequest>) => {
  const send = (response: ExportResponse) => self.postMessage(response);
  try {
    if ('compress' in data) {
      const result = await compressPdf(data.compress, data.preset, (completed, total) => send({ type: 'progress', completed, total }));
      send({ type: 'complete', ...result });
      return;
    }
    if ('images' in data) {
      const entries: [string, Uint8Array][] = [];
      for (const file of data.images) entries.push([file.name, new Uint8Array(await file.arrayBuffer())]);
      const zip = zipSync(Object.fromEntries(entries), { level: 0 });
      send({ type: 'complete', blob: new Blob([new Uint8Array(zip)], { type: 'application/zip' }) });
      return;
    }
    const { groups, sources, imageLayout, imageQuality, name, zip, pageNumbers, watermark } = data;
    const watermarkBytes = await watermark?.image.arrayBuffer();
    const markedPages = new Set(watermark?.pages);
    const sourceById = new Map(sources.map((source) => [source.id, source]));
    const pdfById = new Map<string, PDFDocument>();
    const total = groups.reduce((sum, group) => sum + group.length, 0);
    const files: Record<string, Uint8Array> = {};
    let completed = 0;
    let single: Uint8Array | undefined;

    for (const [groupIndex, group] of groups.entries()) {
      const output = await PDFDocument.create();
      let numberFont: PDFFont | undefined;
      let watermarkImage: PDFImage | undefined;
      const copiedPages = new Map<string, PDFPage>();
      const referencesBySource = new Map<string, PageRef[]>();
      for (const page of group) {
        const references = referencesBySource.get(page.sourceId);
        if (references) references.push(page);
        else referencesBySource.set(page.sourceId, [page]);
      }
      for (const [sourceId, references] of referencesBySource) {
        const source = sourceById.get(sourceId)!;
        if (source.kind !== 'pdf') continue;
        let original = pdfById.get(sourceId);
        if (!original) {
          original = await PDFDocument.load(await source.file.arrayBuffer(), { updateMetadata: false });
          pdfById.set(sourceId, original);
        }
        const copies = await output.copyPages(original, references.map((page) => page.index));
        references.forEach((reference, index) => copiedPages.set(reference.id, copies[index]));
      }

      for (const reference of group) {
        const copy = copiedPages.get(reference.id);
        let page: PDFPage;
        if (copy) {
          copy.setRotation(degrees((copy.getRotation().angle + reference.rotation) % 360));
          page = output.addPage(copy);
        } else {
          page = await addImage(output, sourceById.get(reference.sourceId)!, reference.rotation, imageLayout, imageQuality);
        }
        if (watermark && watermarkBytes && markedPages.has(completed)) {
          watermarkImage ??= await output.embedPng(watermarkBytes);
          const space = displayedPageSpace(page);
          const { x, y, width, height } = placeWatermark(watermark.position, space, watermarkImage);
          page.drawImage(watermarkImage, { ...space.toPage(x, y), width, height, rotate: degrees(space.angle), opacity: watermark.opacity / 100 });
        }
        const number = pageNumbers?.[completed];
        if (number) {
          numberFont ??= await output.embedFont(StandardFonts.Helvetica);
          stampPageNumber(page, numberFont, number);
        }
        send({ type: 'progress', completed: ++completed, total });
      }

      const bytes = await output.save();
      if (zip) files[`${name}-${String(groupIndex + 1).padStart(2, '0')}.pdf`] = bytes;
      else single = bytes;
    }
    const bytes = zip ? zipSync(files, { level: 0 }) : single;
    if (!bytes) throw new WorkspaceError('noPages');
    send({ type: 'complete', blob: new Blob([new Uint8Array(bytes)], { type: zip ? 'application/zip' : 'application/pdf' }) });
  } catch (error) {
    const code = error instanceof WorkspaceError ? error.code
      : error instanceof Error && /encrypt/i.test(error.message) ? 'encrypted' : 'exportFailed';
    send({ type: 'error', code });
  }
};
