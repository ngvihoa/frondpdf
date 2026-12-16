export { PdfPreview } from './pdf-preview';
import exportSource from './generated/export-worker.js';
import { inlineWorker } from './inline-worker';

export function createExportWorker() {
  return inlineWorker(exportSource);
}
