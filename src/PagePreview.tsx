import { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import type { PageRef, SourceFile } from './pages';
import type { PdfPreview } from './pdf-preview';
import { layoutImage, paintImage, type ImageLayoutOptions } from './image-layout';

interface Props {
  page: PageRef;
  source: SourceFile;
  renderer: PdfPreview;
  unavailableLabel: string;
  imageLayout?: ImageLayoutOptions;
  large?: boolean;
}

async function drawImage(
  source: SourceFile, rotation: number, options: ImageLayoutOptions,
  canvas: HTMLCanvasElement, limit: number, signal: AbortSignal,
) {
  const bitmap = await createImageBitmap(source.file, { imageOrientation: 'from-image' });
  try {
    if (signal.aborted) return;
    const { page, image, visible } = layoutImage(bitmap, rotation, options);
    const scale = limit / Math.max(page.width, page.height);
    canvas.width = Math.max(1, Math.round(page.width * scale));
    canvas.height = Math.max(1, Math.round(page.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(canvas.width / page.width, canvas.height / page.height);
    context.beginPath();
    context.rect(visible.x, visible.y, visible.width, visible.height);
    context.clip();
    paintImage(context, bitmap, rotation, image);
  } finally {
    bitmap.close();
  }
}

export function PagePreview({ page, source, renderer, unavailableLabel, imageLayout, large = false }: Props) {
  const preview = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(large);
  const [result, setResult] = useState<'pending' | 'ready' | 'error'>('pending');

  useEffect(() => {
    if (large || !preview.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '120px' });
    observer.observe(preview.current);
    return () => observer.disconnect();
  }, [large]);

  useEffect(() => {
    if (!visible || !canvas.current) return;
    const target = canvas.current;
    const controller = new AbortController();
    const limit = large ? 1440 : 320;
    setResult('pending');
    const drawing = source.kind === 'pdf'
      ? renderer.draw(source.id, page.index, page.rotation, target, limit, controller.signal)
      : drawImage(source, page.rotation, imageLayout!, target, limit, controller.signal);
    void drawing.then(() => {
      if (!controller.signal.aborted) setResult('ready');
    }, () => {
      if (!controller.signal.aborted) setResult('error');
    });
    return () => {
      controller.abort();
      target.width = 1;
      target.height = 1;
    };
  }, [source, renderer, page.index, page.rotation, imageLayout, visible, large]);

  return (
    <div className={large ? 'preview-surface preview-surface-large' : 'preview-surface'} ref={preview}>
      {visible && <canvas hidden={result !== 'ready'} ref={canvas} />}
      {(!visible || result !== 'ready') && <FileText className="preview-placeholder" size={large ? 48 : 28} aria-hidden="true" />}
      {visible && result === 'error' && <span className="preview-error">{unavailableLabel}</span>}
    </div>
  );
}
