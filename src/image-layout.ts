import type { ErrorCode } from './locale';
import { WorkspaceError } from './workspace-error';

const pointsPerMillimeter = 72 / 25.4;
const paperSizes = {
  a4: [210, 297],
  a3: [297, 420],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
} as const;

export type Paper = keyof typeof paperSizes | 'original' | 'custom';
export type ImageQuality = 'full' | 'balanced' | 'small';
export type ImageLayoutOptions = {
  paper: Paper;
  orientation: 'portrait' | 'landscape';
  widthMm: number | '';
  heightMm: number | '';
  marginMm: number | '';
  fit: 'contain' | 'cover';
};

type Size = { width: number; height: number };
type Box = Size & { x: number; y: number };

export const defaultImageLayout: ImageLayoutOptions = {
  paper: 'original', orientation: 'portrait',
  widthMm: 210, heightMm: 297, marginMm: 10, fit: 'contain',
};

export const imagePresets = {
  full: { dpi: null, jpeg: 0.94 },
  balanced: { dpi: 200, jpeg: 0.82 },
  small: { dpi: 150, jpeg: 0.72 },
} as const;

function fixedDimensions(options: ImageLayoutOptions): readonly [number, number] {
  if (options.paper === 'original') throw new Error('Original page size depends on the image.');
  return options.paper === 'custom' ? [Number(options.widthMm), Number(options.heightMm)] : paperSizes[options.paper];
}

export function imageLayoutError(options: ImageLayoutOptions): ErrorCode | undefined {
  if (options.paper === 'original') return;
  const [width, height] = fixedDimensions(options);
  if (options.paper === 'custom' && (![width, height].every((dimension) => dimension >= 25 && dimension <= 1000))) {
    return 'paperDimensions';
  }
  if (options.marginMm === '' || !Number.isFinite(options.marginMm) || options.marginMm < 0
    || options.marginMm * 2 >= Math.min(width, height)) {
    return 'paperMargin';
  }
}

export function layoutImage(bitmap: Size, rotation: number, options: ImageLayoutOptions) {
  const error = imageLayoutError(options);
  if (error) throw new WorkspaceError(error);

  const sideways = rotation % 180 !== 0;
  const oriented = sideways ? { width: bitmap.height, height: bitmap.width } : bitmap;
  if (options.paper === 'original') {
    const page = { width: oriented.width * 0.75, height: oriented.height * 0.75 };
    const image = { ...page, x: 0, y: 0 };
    return { page, image, visible: image, oriented };
  }

  const dimensions = fixedDimensions(options);
  const short = Math.min(...dimensions) * pointsPerMillimeter;
  const long = Math.max(...dimensions) * pointsPerMillimeter;
  const page = options.orientation === 'landscape' ? { width: long, height: short } : { width: short, height: long };
  const margin = Number(options.marginMm) * pointsPerMillimeter;
  const frame = { x: margin, y: margin, width: page.width - 2 * margin, height: page.height - 2 * margin };
  const fit = options.fit === 'cover' ? Math.max : Math.min;
  const scale = fit(frame.width / oriented.width, frame.height / oriented.height);
  const width = oriented.width * scale;
  const height = oriented.height * scale;
  const image = { width, height, x: (page.width - width) / 2, y: (page.height - height) / 2 };
  return { page, image, visible: options.fit === 'cover' ? frame : image, oriented };
}

export function imageRasterSize(layout: ReturnType<typeof layoutImage>, options: ImageLayoutOptions, quality: ImageQuality) {
  const native = layout.oriented.width / layout.image.width;
  const { dpi } = imagePresets[quality];
  const target = dpi === null ? native
    : options.paper === 'original' ? (paperSizes.a4[1] * dpi / 25.4) / Math.max(layout.image.width, layout.image.height)
      : dpi / 72;
  const scale = Math.min(native, target);
  return {
    width: Math.max(1, Math.round(layout.visible.width * scale)),
    height: Math.max(1, Math.round(layout.visible.height * scale)),
  };
}

export function paintImage(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bitmap: ImageBitmap,
  rotation: number,
  image: Box,
) {
  const sideways = rotation % 180 !== 0;
  const width = sideways ? image.height : image.width;
  const height = sideways ? image.width : image.height;
  context.save();
  context.imageSmoothingQuality = 'high';
  context.translate(image.x + image.width / 2, image.y + image.height / 2);
  context.rotate(rotation * Math.PI / 180);
  context.drawImage(bitmap, -width / 2, -height / 2, width, height);
  context.restore();
}
