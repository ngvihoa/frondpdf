import { parseRanges } from './pages';
import { WorkspaceError } from './workspace-error';

export const numberPositions = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
export type NumberPosition = typeof numberPositions[number];
export type NumberingOptions = { enabled: boolean; position: NumberPosition; start: number | ''; ranges: string };
export type PageNumber = { label: string; position: NumberPosition };

export const defaultNumbering: NumberingOptions = { enabled: false, position: 'bottom-center', start: 1, ranges: '' };

export function numberOutputPages(count: number, options: NumberingOptions): (PageNumber | undefined)[] {
  const result: (PageNumber | undefined)[] = Array(count).fill(undefined);
  if (!options.enabled) return result;
  const start = Number(options.start);
  if (!Number.isInteger(start) || start < 1 || start > 999_999) throw new WorkspaceError('numberStart');
  let targets: number[];
  try {
    targets = options.ranges.trim()
      ? parseRanges(options.ranges, count)
      : Array.from({ length: count }, (_, index) => index);
  } catch {
    throw new WorkspaceError('numberRange');
  }
  targets.forEach((index, offset) => {
    result[index] = { label: String(start + offset), position: options.position };
  });
  return result;
}

export function placePageNumber(number: PageNumber, width: number, height: number) {
  const margin = Math.min(18, width / 12, height / 12);
  // Helvetica digits have a fixed advance of 556 units per 1,000.
  const advance = number.label.length * 0.556;
  const size = Math.min(12, (width - 2 * margin) / advance, (height - 2 * margin) / 2);
  const [vertical, horizontal] = number.position.split('-');
  const textWidth = size * advance;
  const x = horizontal === 'left' ? margin : horizontal === 'right' ? width - margin - textWidth : (width - textWidth) / 2;
  return { x, y: vertical === 'bottom' ? margin : height - margin - size, size };
}

export function paintPageNumber(canvas: HTMLCanvasElement, number: PageNumber, size: { width: number; height: number }) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const placement = placePageNumber(number, size.width, size.height);
  context.save();
  context.setTransform(canvas.width / size.width, 0, 0, canvas.height / size.height, 0, 0);
  context.fillStyle = '#000';
  context.font = `${placement.size}px Helvetica, Arial, sans-serif`;
  context.textBaseline = 'alphabetic';
  context.fillText(number.label, placement.x, size.height - placement.y);
  context.restore();
}
