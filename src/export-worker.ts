import { zipSync } from 'fflate';
import { degrees, PageSizes, PDFDocument, type PDFPage } from 'pdf-lib';
import type { PageRef, PaperSize, SourceFile } from './pages';

export interface ExportRequest {
  groups: PageRef[][];
  sources: SourceFile[];
  paper: PaperSize;
  name: string;
  zip: boolean;
}

export type ExportResponse =
  | { type: 'progress'; completed: number; total: number }
  | { type: 'complete'; blob: Blob }
  | { type: 'error'; message: string };

const IMAGE_PIXEL_LIMIT = 32_000_000;

async function addImage(output: PDFDocument, source: SourceFile, angle: number, paper: PaperSize) {
  const bitmap = await createImageBitmap(source.file, { imageOrientation: 'from-image' });
  try {
    if (bitmap.width * bitmap.height > IMAGE_PIXEL_LIMIT) throw new Error('Ảnh vượt quá 32 megapixel.');
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Trình duyệt không tạo được trang ảnh.');
    context.drawImage(bitmap, 0, 0);
    const type = source.kind === 'jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await canvas.convertToBlob({ type, quality: 0.94 });
    const bytes = await blob.arrayBuffer();
    const image = type === 'image/jpeg' ? await output.embedJpg(bytes) : await output.embedPng(bytes);
    const naturalSize = image.scale(72 / 96);
    const isSideways = angle % 180 !== 0;
    const pageSize: [number, number] = paper === 'a4'
      ? (isSideways ? [PageSizes.A4[1], PageSizes.A4[0]] : PageSizes.A4)
      : [naturalSize.width, naturalSize.height];
    const page = output.addPage(pageSize);
    const margin = paper === 'a4' ? 24 : 0;
    const fitted = image.scaleToFit(page.getWidth() - 2 * margin, page.getHeight() - 2 * margin);
    page.drawImage(image, {
      ...fitted,
      x: (page.getWidth() - fitted.width) / 2,
      y: (page.getHeight() - fitted.height) / 2,
    });
    page.setRotation(degrees(angle));
  } finally {
    bitmap.close();
  }
}

self.onmessage = async ({ data }: MessageEvent<ExportRequest>) => {
  const send = (response: ExportResponse) => self.postMessage(response);
  try {
    const { groups, sources, paper, name, zip } = data;
    const sourceById = new Map(sources.map((source) => [source.id, source]));
    const pdfById = new Map<string, PDFDocument>();
    const total = groups.reduce((sum, group) => sum + group.length, 0);
    const files: Record<string, Uint8Array> = {};
    let completed = 0;
    let single: Uint8Array | undefined;

    for (const [groupIndex, group] of groups.entries()) {
      const output = await PDFDocument.create();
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
        if (copy) {
          copy.setRotation(degrees((copy.getRotation().angle + reference.rotation) % 360));
          output.addPage(copy);
        } else {
          await addImage(output, sourceById.get(reference.sourceId)!, reference.rotation, paper);
        }
        send({ type: 'progress', completed: ++completed, total });
      }

      const bytes = await output.save();
      if (zip) files[`${name}-${String(groupIndex + 1).padStart(2, '0')}.pdf`] = bytes;
      else single = bytes;
    }
    const bytes = zip ? zipSync(files, { level: 0 }) : single;
    if (!bytes) throw new Error('Chưa có trang để xuất.');
    send({ type: 'complete', blob: new Blob([new Uint8Array(bytes)], { type: zip ? 'application/zip' : 'application/pdf' }) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    const message = /encrypt/i.test(detail)
      ? 'PDF được mã hóa. Hãy chọn bản PDF không có mật khẩu.'
      : detail.startsWith('Ảnh') || detail.startsWith('Trình duyệt')
        ? detail
        : 'Không thể tạo tệp từ tài liệu này. Kiểm tra tệp nguồn hoặc thử xuất ít trang hơn.';
    send({ type: 'error', message });
  }
};
