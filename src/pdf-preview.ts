import { AnnotationMode, getDocument, PDFWorker, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import PreviewWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline';
import { WorkspaceError } from './workspace-error';
import { canvasDimensions, type RasterSize } from './page-raster';

const bundledFiles = import.meta.glob<string>([
  '../node_modules/pdfjs-dist/cmaps/*.bcmap',
  '../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
  '../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm',
], { eager: true, import: 'default', query: '?url&inline' });
const bundledAssets = new Map(Object.entries(bundledFiles).map(([path, value]) => [path.split('/').at(-1), value]));

class LocalPdfAssets {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array<ArrayBuffer>> {
    const url = bundledAssets.get(filename);
    if (!url) throw new Error('PDF resource missing from the build.');
    const base64 = url.slice(url.indexOf(',') + 1);
    return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  }
}

export class PdfPreview {
  private readonly port = new PreviewWorker();
  private readonly worker = PDFWorker.create({ port: this.port });
  private readonly tasks = new Map<string, PDFDocumentLoadingTask>();

  async open(id: string, file: File, strict = false) {
    const task = getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      worker: this.worker,
      BinaryDataFactory: LocalPdfAssets,
      useWorkerFetch: false,
      useSystemFonts: true,
      enableXfa: false,
      stopAtErrors: strict,
      maxImageSize: strict ? -1 : 32_000_000,
      canvasMaxAreaInBytes: 64_000_000,
    });
    this.tasks.set(id, task);
    try {
      const pdf = await task.promise;
      const { info } = await pdf.getMetadata();
      const metadata = info as Record<string, unknown>;
      if (metadata.EncryptFilterName || metadata.IsEncrypted) {
        throw new WorkspaceError('encrypted');
      }
      return {
        count: pdf.numPages,
        hasInteractiveContent: Boolean(metadata.IsAcroFormPresent || metadata.IsXFAPresent || metadata.IsSignaturesPresent),
      };
    } catch (error) {
      this.tasks.delete(id);
      void task.destroy().catch(() => undefined);
      if (error instanceof Error && error.name === 'PasswordException') {
        throw new WorkspaceError('passwordRequired');
      }
      throw error;
    }
  }

  async remove(id: string) {
    const task = this.tasks.get(id);
    this.tasks.delete(id);
    await task?.destroy();
  }

  async readText(id: string, index: number, signal: AbortSignal) {
    const task = this.tasks.get(id);
    if (!task) throw new WorkspaceError('unreadable');
    const document = await task.promise;
    const page = await document.getPage(index + 1);
    signal.throwIfAborted();
    const { items } = await page.getTextContent();
    signal.throwIfAborted();
    return items.filter((item) => 'str' in item);
  }

  async draw(id: string, index: number, rotation: number, canvas: HTMLCanvasElement, size: RasterSize, signal: AbortSignal, omitAnnotations = false) {
    const task = this.tasks.get(id);
    if (!task) throw new WorkspaceError('unreadable');
    const pdf = await task.promise;
    const page = await pdf.getPage(index + 1);
    signal.throwIfAborted();
    const angle = (page.rotate + rotation) % 360;
    const natural = page.getViewport({ scale: 1, rotation: angle });
    const { width, height, scale } = canvasDimensions(natural.width, natural.height, size);
    const viewport = page.getViewport({ scale, rotation: angle });
    canvas.width = width;
    canvas.height = height;
    const render = page.render({
      canvas, viewport,
      annotationMode: omitAnnotations ? AnnotationMode.DISABLE : AnnotationMode.ENABLE,
      // Redaction preview and output must map normalized coordinates to the same page positions.
      transform: omitAnnotations ? [width / viewport.width, 0, 0, height / viewport.height, 0, 0] : undefined,
    });
    const cancel = () => render.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try {
      await render.promise;
      return omitAnnotations
        ? { width: natural.width, height: natural.height }
        : { width: natural.width / page.userUnit, height: natural.height / page.userUnit };
    } finally {
      signal.removeEventListener('abort', cancel);
      page.cleanup();
    }
  }

  destroy() {
    this.tasks.clear();
    this.worker.destroy();
    this.port.terminate();
  }
}
