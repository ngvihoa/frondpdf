import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { ArrowLeft, ArrowRight, Undo2 } from 'lucide-react';
import type { Copy, ErrorCode } from './locale';
import type { SourceFile } from './pages';
import { PdfPreview } from './pdf-preview';
import { buildRedactedPdf, checkRedactionSource, redactionRegion, type Point, type Region } from './pdf-redaction';
import { WorkspaceError } from './workspace-error';

interface Props {
  source: SourceFile;
  text: Copy;
  onDownload: (pdf: Blob, source: File) => void;
}

function point(event: PointerEvent<HTMLDivElement>): Point {
  const box = event.currentTarget.getBoundingClientRect();
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
}

export function RedactionEditor({ source, text, onDownload }: Props) {
  const renderer = useRef<PdfPreview | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const exportJob = useRef<AbortController | null>(null);
  const gesture = useRef<{ pointer: number; start: Point } | null>(null);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(0);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Region>();
  const [regions, setRegions] = useState(new Map<number, Region[]>());
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<ErrorCode>();
  const [downloaded, setDownloaded] = useState(false);
  const visibleRegions = regions.get(page) ?? [];

  useEffect(() => {
    const controller = new AbortController();
    let preview: PdfPreview | undefined;
    async function prepare() {
      try {
        const expected = await checkRedactionSource(source.file, controller.signal);
        controller.signal.throwIfAborted();
        preview = new PdfPreview();
        renderer.current = preview;
        const result = await preview.open(source.id, source.file, true);
        controller.signal.throwIfAborted();
        if (result.count !== expected || result.hasInteractiveContent) throw new WorkspaceError('redactUnsupported');
        setCount(result.count);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof WorkspaceError ? failure.code : 'redactUnsupported');
      }
    }
    void prepare();
    return () => {
      controller.abort();
      exportJob.current?.abort();
      preview?.destroy();
      renderer.current = null;
    };
  }, [source]);

  useEffect(() => {
    if (!count || !renderer.current || !canvas.current) return;
    const controller = new AbortController();
    void renderer.current.draw(source.id, page, 0, canvas.current, 1200, controller.signal, true).then(
      () => { if (!controller.signal.aborted) setReady(true); },
      () => { if (!controller.signal.aborted) setError('redactUnsupported'); },
    );
    return () => controller.abort();
  }, [count, page, source.id]);

  function navigate(next: number) {
    gesture.current = null;
    setDraft(undefined);
    setReady(false);
    setError(undefined);
    setPage(next);
  }

  function add(region: Region) {
    setRegions((previous) => new Map(previous).set(page, [...(previous.get(page) ?? []), region]));
    setDownloaded(false);
    setError(undefined);
  }

  function addFromFields(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || exportJob.current) return;
    const data = new FormData(event.currentTarget);
    const [left, top, right, bottom] = ['left', 'top', 'right', 'bottom'].map((key) => Number(data.get(key)) / 100);
    if (left >= right || top >= bottom) {
      setError('redactCoordinates');
      return;
    }
    add({ left, top, right, bottom });
  }

  function undo() {
    setRegions((previous) => {
      const next = new Map(previous);
      if (visibleRegions.length === 1) next.delete(page);
      else next.set(page, visibleRegions.slice(0, -1));
      return next;
    });
    setDownloaded(false);
  }

  async function download() {
    if (exportJob.current || !renderer.current || !regions.size || !ready) return;
    const controller = new AbortController();
    exportJob.current = controller;
    setDownloaded(false);
    setError(undefined);
    try {
      const pdf = await buildRedactedPdf(renderer.current, source.id, count, regions, controller.signal, setProgress);
      if (!controller.signal.aborted) {
        onDownload(pdf, source.file);
        setDownloaded(true);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof WorkspaceError ? failure.code : 'redactFailed');
    } finally {
      if (!controller.signal.aborted) {
        exportJob.current = null;
        setProgress(0);
      }
    }
  }

  return (
    <>
      <p className="password-filename">{source.file.name}</p>
      <p>{text.redactHint}</p>
      {!count && !error && <p role="status">{text.redactPreparing}</p>}
      {!!count && <>
        <div className="redaction-nav">
          <button type="button" className="button secondary" aria-label={text.previousPage}
            disabled={page === 0 || !!progress} onClick={() => navigate(page - 1)}><ArrowLeft size={16} /></button>
          <span>{text.previewPosition(page + 1, count)}</span>
          <button type="button" className="button secondary" aria-label={text.nextPage}
            disabled={page === count - 1 || !!progress} onClick={() => navigate(page + 1)}><ArrowRight size={16} /></button>
        </div>
        <div className="redaction-preview" hidden={!ready} onPointerDown={(event) => {
          if (exportJob.current || gesture.current || event.button !== 0) return;
          const start = point(event);
          gesture.current = { pointer: event.pointerId, start };
          event.currentTarget.setPointerCapture(event.pointerId);
          setDraft(redactionRegion(start, start));
        }} onPointerMove={(event) => {
          if (gesture.current?.pointer === event.pointerId) setDraft(redactionRegion(gesture.current.start, point(event)));
        }} onPointerUp={(event) => {
          if (gesture.current?.pointer !== event.pointerId) return;
          const region = redactionRegion(gesture.current.start, point(event));
          gesture.current = null;
          setDraft(undefined);
          if (region.right - region.left >= .003 && region.bottom - region.top >= .003) add(region);
        }} onLostPointerCapture={(event) => {
          if (gesture.current?.pointer !== event.pointerId) return;
          gesture.current = null;
          setDraft(undefined);
        }}>
          <canvas ref={canvas} aria-label={text.redactPreview} role="img" />
          {(draft ? [...visibleRegions, draft] : visibleRegions).map((region, index) => (
            <div key={index} className="redaction-region" aria-hidden="true" style={{
              left: `${region.left * 100}%`, top: `${region.top * 100}%`,
              width: `${(region.right - region.left) * 100}%`, height: `${(region.bottom - region.top) * 100}%`,
            }} />
          ))}
        </div>
        <details className="redaction-coordinates">
          <summary>{text.redactCoordinates}</summary>
          <form onSubmit={addFromFields}>
            <fieldset disabled={!ready || !!progress}>
              {Object.entries(text.redactEdges).map(([edge, label]) => (
                <label key={edge}>{label}<input type="number" name={edge} min="0" max="100" step="any" required /></label>
              ))}
              <button type="submit" className="button secondary">{text.redactAdd}</button>
            </fieldset>
          </form>
        </details>
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={!visibleRegions.length || !!progress} onClick={undo}>
            <Undo2 size={16} /> {text.redactUndo}
          </button>
          <button type="button" className="button primary" disabled={!regions.size || !ready || !!progress} onClick={() => void download()}>
            {text.redactDownload}
          </button>
        </div>
      </>}
      {!!progress && <p role="status">{text.redactProgress(progress, count)}</p>}
      {downloaded && <p role="status">{text.redactSuccess}</p>}
      {error && <p role="alert">{text.errors[error]}</p>}
    </>
  );
}
