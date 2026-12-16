import type { ExportRequest, ExportResponse } from './export-worker';
import type { ImageLayoutOptions } from './image-layout';
import type { PageRef, SourceFile } from './pages';
import type { PdfPreview } from './pdf-preview';
import { drawImagePage } from './page-raster';
import { WorkspaceError } from './workspace-error';

export type ImageFormat = 'png' | 'jpg' | 'webp';
const imageMime: Record<ImageFormat, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export function runExportWorker(
  worker: Worker, request: ExportRequest, signal: AbortSignal,
  progress: (completed: number, total: number) => void,
) {
  return new Promise<Extract<ExportResponse, { type: 'complete' }>>((resolve, reject) => {
    function cleanup() {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ExportResponse>) => {
      if (data.type === 'progress') {
        progress(data.completed, data.total);
        return;
      }
      cleanup();
      if (data.type === 'complete') resolve(data);
      else reject(new WorkspaceError(data.code));
    };
    worker.onerror = () => {
      cleanup();
      reject(new WorkspaceError('startExport'));
    };
    try {
      worker.postMessage(request);
    } catch {
      cleanup();
      reject(new WorkspaceError('startExport'));
    }
  });
}

export async function exportPageImages(
  pages: PageRef[], sources: ReadonlyMap<string, SourceFile>, renderer: PdfPreview,
  options: { format: ImageFormat; dpi: number; filename: string; layout: ImageLayoutOptions },
  signal: AbortSignal, progress: (completed: number, total: number) => void,
) {
  const canvas = document.createElement('canvas');
  const files: File[] = [];
  const mime = imageMime[options.format];
  let bytes = 0;
  try {
    for (const [index, page] of pages.entries()) {
      signal.throwIfAborted();
      const source = sources.get(page.sourceId)!;
      if (source.kind === 'pdf') {
        await renderer.draw(source.id, page.index, page.rotation, canvas, { dpi: options.dpi }, signal);
      } else {
        await drawImagePage(source.file, page.rotation, options.layout, canvas, { dpi: options.dpi }, signal);
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.92));
      signal.throwIfAborted();
      if (!blob || blob.type !== mime) throw new WorkspaceError(options.format === 'webp' ? 'webpEncoding' : 'imageEncoding');
      bytes += blob.size;
      if (bytes > 200_000_000) throw new WorkspaceError('imageExportLimit');
      const suffix = pages.length === 1 ? '' : `-${String(index + 1).padStart(3, '0')}`;
      files.push(new File([blob], `${options.filename}${suffix}.${options.format}`, { type: mime }));
      progress(index + 1, pages.length);
    }
    return files;
  } finally {
    canvas.width = canvas.height = 1;
  }
}
