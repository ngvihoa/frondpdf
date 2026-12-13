import type { PDFPage } from 'pdf-lib';

export function displayedPageSpace(page: PDFPage) {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const left = Math.max(media.x, crop.x);
  const bottom = Math.max(media.y, crop.y);
  const width = Math.min(media.x + media.width, crop.x + crop.width) - left;
  const height = Math.min(media.y + media.height, crop.y + crop.height) - bottom;
  const bounds = width > 0 && height > 0 ? { x: left, y: bottom, width, height } : media;
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const sideways = angle === 90 || angle === 270;

  function toPage(x: number, y: number) {
    switch (angle) {
      case 90: return { x: bounds.x + bounds.width - y, y: bounds.y + x };
      case 180: return { x: bounds.x + bounds.width - x, y: bounds.y + bounds.height - y };
      case 270: return { x: bounds.x + y, y: bounds.y + bounds.height - x };
      default: return { x: bounds.x + x, y: bounds.y + y };
    }
  }

  return { width: sideways ? bounds.height : bounds.width, height: sideways ? bounds.width : bounds.height, angle, toPage };
}
