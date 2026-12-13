import { numberPositions, type NumberPosition } from './page-numbering';
import { fileKind, parseRanges, type SourceFile } from './pages';
import { WorkspaceError } from './workspace-error';

export const watermarkPositions = ['center', ...numberPositions] as const;
export type WatermarkPosition = 'center' | NumberPosition;
export type WatermarkOptions = {
  enabled: boolean;
  kind: 'text' | 'image';
  text: string;
  position: WatermarkPosition;
  opacity: number;
  ranges: string;
};
export type WatermarkImage = SourceFile & { kind: 'png' | 'jpeg' };
export type WatermarkPlacement = Pick<WatermarkOptions, 'position' | 'opacity'>;
export type WatermarkExport = WatermarkPlacement & { image: Blob; pages: number[] };

export const defaultWatermark: WatermarkOptions = {
  enabled: false, kind: 'text', text: '', position: 'center', opacity: 30, ranges: '',
};

export function watermarkPages(count: number, options: WatermarkOptions, image?: WatermarkImage) {
  if (options.kind === 'text' && !options.text.trim()) throw new WorkspaceError('watermarkText');
  if (options.kind === 'image' && !image) throw new WorkspaceError('watermarkImage');
  try {
    return options.ranges.trim() ? parseRanges(options.ranges, count) : Array.from({ length: count }, (_, index) => index);
  } catch {
    throw new WorkspaceError('watermarkRange');
  }
}

export async function readWatermarkImage(file: File): Promise<WatermarkImage> {
  if (file.size > 10_000_000) throw new WorkspaceError('watermarkImageLimit');
  const kind = fileKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
  if (kind !== 'jpeg' && kind !== 'png') throw new WorkspaceError('watermarkImage');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 16_000_000) throw new WorkspaceError('watermarkImageLimit');
    return { id: crypto.randomUUID(), file, kind };
  } finally {
    bitmap.close();
  }
}

export async function renderWatermark(options: WatermarkOptions, image?: WatermarkImage) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new WorkspaceError('watermarkRender');
  if (options.kind === 'image') {
    if (!image) throw new WorkspaceError('watermarkImage');
    const bitmap = await createImageBitmap(image.file, { imageOrientation: 'from-image' });
    try {
      const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
  } else {
    const label = options.text.trim();
    const font = '600 96px system-ui, sans-serif';
    context.font = font;
    const metrics = context.measureText(label);
    const left = Math.max(0, metrics.actualBoundingBoxLeft);
    const width = Math.max(metrics.width, metrics.actualBoundingBoxRight) + left + 12;
    const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent + 12;
    const scale = Math.min(1, 2048 / width);
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.scale(scale, scale);
    context.font = font;
    context.fillStyle = '#161616';
    context.fillText(label, left + 6, metrics.actualBoundingBoxAscent + 6);
  }
  return canvas;
}

export function placeWatermark(position: WatermarkPosition, page: { width: number; height: number }, image: { width: number; height: number }) {
  const margin = Math.min(24, page.width / 12, page.height / 12);
  const scale = Math.min(page.width * 0.55 / image.width, page.height * 0.25 / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const [vertical, horizontal] = position.split('-');
  const x = horizontal === 'left' ? margin : horizontal === 'right' ? page.width - margin - width : (page.width - width) / 2;
  const y = vertical === 'bottom' ? margin : vertical === 'top' ? page.height - margin - height : (page.height - height) / 2;
  return { x, y, width, height };
}

export function paintWatermark(canvas: HTMLCanvasElement, page: { width: number; height: number }, image: HTMLCanvasElement, options: WatermarkPlacement) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const box = placeWatermark(options.position, page, image);
  context.save();
  context.setTransform(canvas.width / page.width, 0, 0, canvas.height / page.height, 0, 0);
  context.globalAlpha = options.opacity / 100;
  context.drawImage(image, box.x, page.height - box.y - box.height, box.width, box.height);
  context.restore();
}
