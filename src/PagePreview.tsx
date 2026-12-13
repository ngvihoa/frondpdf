import { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import type { PageRef, SourceFile } from './pages';
import type { PdfPreview } from './pdf-preview';
import type { ImageLayoutOptions } from './image-layout';
import { drawImagePage } from './page-raster';
import { paintPageNumber, type PageNumber } from './page-numbering';
import { paintWatermark, type WatermarkPlacement } from './watermark';

interface Props {
  page: PageRef;
  source: SourceFile;
  renderer: PdfPreview;
  unavailableLabel: string;
  imageLayout?: ImageLayoutOptions;
  pageNumber?: PageNumber;
  watermark?: { image: HTMLCanvasElement; placement: WatermarkPlacement };
  large?: boolean;
}

export function PagePreview({ page, source, renderer, unavailableLabel, imageLayout, pageNumber, watermark, large = false }: Props) {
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
      : drawImagePage(source.file, page.rotation, imageLayout!, target, limit, controller.signal);
    void drawing.then((size) => {
      if (controller.signal.aborted) return;
      if (watermark) paintWatermark(target, size, watermark.image, watermark.placement);
      if (pageNumber) paintPageNumber(target, pageNumber, size);
      setResult('ready');
    }, () => {
      if (!controller.signal.aborted) setResult('error');
    });
    return () => {
      controller.abort();
      target.width = 1;
      target.height = 1;
    };
  }, [source, renderer, page.index, page.rotation, imageLayout, pageNumber, watermark, visible, large]);

  return (
    <div className={large ? 'preview-surface preview-surface-large' : 'preview-surface'} ref={preview}>
      {visible && <canvas hidden={result !== 'ready'} ref={canvas} />}
      {(!visible || result !== 'ready') && <FileText className="preview-placeholder" size={large ? 48 : 28} aria-hidden="true" />}
      {visible && result === 'error' && <span className="preview-error">{unavailableLabel}</span>}
    </div>
  );
}
