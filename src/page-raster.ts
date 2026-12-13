import { layoutImage, paintImage, type ImageLayoutOptions } from './image-layout';
import { WorkspaceError } from './workspace-error';

export type RasterSize = number | { dpi: number };

export function canvasDimensions(width: number, height: number, size: RasterSize) {
  const scale = typeof size === 'number' ? size / Math.max(width, height) : size.dpi / 72;
  const w = Math.max(1, Math.ceil(width * scale));
  const h = Math.max(1, Math.ceil(height * scale));
  if (!Number.isFinite(w * h) || w * h > 32_000_000 || Math.max(w, h) > 16_384) {
    throw new WorkspaceError('rasterLimit');
  }
  return { width: w, height: h, scale };
}

export async function drawImagePage(
  file: File, rotation: number, options: ImageLayoutOptions,
  canvas: HTMLCanvasElement, size: RasterSize, signal: AbortSignal,
) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    signal.throwIfAborted();
    const { page, image, visible } = layoutImage(bitmap, rotation, options);
    const { width, height } = canvasDimensions(page.width, page.height, size);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new WorkspaceError('imageCanvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.save();
    context.scale(width / page.width, height / page.height);
    context.beginPath();
    context.rect(visible.x, visible.y, visible.width, visible.height);
    context.clip();
    paintImage(context, bitmap, rotation, image);
    context.restore();
    return page;
  } finally {
    bitmap.close();
  }
}
