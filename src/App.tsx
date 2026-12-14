import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDown, ArrowDownAZ, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, CircleHelp,
  Download, File, FileImage, FileText, GripVertical, Layers3, LockKeyhole,
  Plus, RotateCcw, RotateCw, Scissors, Settings, ShieldCheck, Trash2, Undo2, X,
} from 'lucide-react';
import { PagePreview } from './PagePreview';
import type { PdfPreview } from './pdf-preview';
import { fileKind, filenameStem, type PageRef } from './pages';
import { exportPageGroups, PAGE_LIMIT, type ExportScope } from './export-pages';
import { defaultNumbering, numberOutputPages, type NumberingOptions, type PageNumber } from './page-numbering';
import { PageNumberSettings } from './PageNumberSettings';
import { WatermarkSettings } from './WatermarkSettings';
import {
  defaultWatermark, readWatermarkImage, renderWatermark, watermarkPages,
  type WatermarkExport, type WatermarkImage, type WatermarkOptions, type WatermarkPlacement,
} from './watermark';
import { defaultImageLayout, imageLayoutError, type ImageLayoutOptions, type ImageQuality } from './image-layout';
import { ImageExportSettings } from './ImageExportSettings';
import type { ExportRequest } from './export-worker';
import { CompressionPanel } from './CompressionPanel';
import type { CompressionPreset } from './compression-options';
import { exportPageImages, runExportWorker, type ImageFormat } from './image-export';
import { copy, localeFromPath, localePaths, type Copy, type ErrorCode, type Locale } from './locale';
import { seoFor } from './seo';
import { WorkspaceError } from './workspace-error';
import { cleanupExpiredDrafts, LocalDraft, type DraftSource } from './local-draft';

type Mode = 'workspace' | 'extract' | 'images';
type ExportFormat = 'pdf' | 'zip' | ImageFormat;
type Entry = DraftSource;
type History = { pages: PageRef[]; past: PageRef[][]; future: PageRef[][] };
type Message = (text: Copy) => string;
type Feedback = { message: Message; error?: boolean };
type ActiveJob = { kind: 'import' | 'export' | 'preview' | 'compress'; cancel?: () => void };
type OutputPreview = {
  pages: PageRef[];
  numbers?: (PageNumber | undefined)[];
  watermark?: { image: HTMLCanvasElement; placement: WatermarkPlacement; pages: number[] };
  index: number;
};
type DraftWorkspace = {
  history: History;
  mode: Mode;
  selected: string[];
  scope: ExportScope;
  ranges: string;
  format: ExportFormat;
  imageDpi?: number;
  numbering?: NumberingOptions;
  watermark?: WatermarkOptions;
  watermarkImageId?: string;
  name: string;
  imageLayout: ImageLayoutOptions;
  imageQuality: ImageQuality;
};

const EMPTY: History = { pages: [], past: [], future: [] };
const FILE_LIMIT = 60 * 1024 * 1024;
const SESSION_LIMIT = 150 * 1024 * 1024;
const IMAGE_DPI_OPTIONS = [72, 150, 300];
const DEFAULT_IMAGE_DPI = 150;
const PAGE_DRAG = 'application/x-frondpdf-page';

const options = [
  { id: 'workspace', icon: Layers3 },
  { id: 'extract', icon: Scissors },
  { id: 'images', icon: FileImage },
] as const;

function Dialog({ title, children, close, closeLabel }: { title: string; children: ReactNode; close: () => void; closeLabel: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="dialog-content">
        <header className="dialog-header">
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label={closeLabel} onClick={close}><X size={20} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function App() {
  const [locale, setLocale] = useState(() => localeFromPath(window.location.pathname));
  const text = copy[locale];
  const [mode, setMode] = useState<Mode>('workspace');
  const [, , heading, lead] = text.tools[mode];
  const [history, setHistory] = useState<History>(EMPTY);
  const [sources, setSources] = useState(new Map<string, Entry>());
  const [selected, setSelected] = useState(new Set<string>());
  const [scope, setScope] = useState<ExportScope>('all');
  const [ranges, setRanges] = useState('');
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [imageDpi, setImageDpi] = useState(DEFAULT_IMAGE_DPI);
  const [numbering, setNumbering] = useState(defaultNumbering);
  const [watermark, setWatermark] = useState(defaultWatermark);
  const [watermarkImage, setWatermarkImage] = useState<WatermarkImage>();
  const [imageLayout, setImageLayout] = useState(defaultImageLayout);
  const [imageQuality, setImageQuality] = useState<ImageQuality>('full');
  const [name, setName] = useState('frondpdf');
  const [feedback, setFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState<{ message: Message }>();
  const [fileHover, setFileHover] = useState(false);
  const [dropPage, setDropPage] = useState<string>();
  const [previewId, setPreviewId] = useState<string>();
  const [outputPreview, setOutputPreview] = useState<OutputPreview>();
  const [showHelp, setShowHelp] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toolkit, setToolkit] = useState<typeof import('./pdf-toolkit') | 'failed'>();
  const [restoreComplete, setRestoreComplete] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [draft, setDraft] = useState<LocalDraft<DraftWorkspace>>();
  const [draftStatus, setDraftStatus] = useState<'saving' | 'saved' | 'failed'>();
  const [changingDraft, setChangingDraft] = useState(false);
  const [draftError, setDraftError] = useState<'unavailable' | 'removeFailed'>();
  const toolsReady = toolkit !== undefined && toolkit !== 'failed' && restoreComplete;

  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<PdfPreview | null>(null);
  const activeJob = useRef<ActiveJob | null>(null);
  const downloadUrls = useRef(new Set<string>());
  const fileDragDepth = useRef(0);
  const { pages, past, future } = history;
  const selectedPages = pages.filter((page) => selected.has(page.id));
  const currentSources = new Set(pages.map((page) => page.sourceId));
  const pdfSources = [...currentSources].map((id) => sources.get(id)!).filter((source) => source.kind === 'pdf');
  const imagePages = pages.filter((page) => sources.get(page.sourceId)?.kind !== 'pdf');
  const hasImages = imagePages.length > 0;
  const hasInteractiveContent = [...currentSources].some((id) => sources.get(id)?.hasInteractiveContent);
  const previewPage = pages.find((page) => page.id === previewId);
  const previewIndex = previewPage ? pages.indexOf(previewPage) : -1;
  const canExport = !busy && pages.length > 0 && (scope !== 'selected' || selectedPages.length > 0);
  const imageFormat = format === 'png' || format === 'jpg' ? format : undefined;
  const draftMessage = draftStatus ? text.draftStatus[draftStatus] : undefined;

  function resetWorkspace() {
    activeJob.current?.cancel?.();
    activeJob.current = null;
    preview.current?.destroy();
    preview.current = null;
    for (const url of downloadUrls.current) URL.revokeObjectURL(url);
    downloadUrls.current.clear();
    if (input.current) input.current.value = '';
    fileDragDepth.current = 0;
    setHistory(EMPTY);
    setSources(new Map());
    setSelected(new Set());
    setPreviewId(undefined);
    setOutputPreview(undefined);
    setBusy(undefined);
    setMode('workspace');
    setScope('all');
    setRanges('');
    setFormat('pdf');
    setImageDpi(DEFAULT_IMAGE_DPI);
    setNumbering(defaultNumbering);
    setWatermark(defaultWatermark);
    setWatermarkImage(undefined);
    setImageLayout(defaultImageLayout);
    setImageQuality('full');
    setName('frondpdf');
    setFeedback(undefined);
    setFileHover(false);
    setDropPage(undefined);
    setConfirmClear(false);
    setShowHelp(false);
  }

  useEffect(() => {
    if (draft) return;
    window.addEventListener('pagehide', resetWorkspace);
    return () => window.removeEventListener('pagehide', resetWorkspace);
  }, [draft]);

  useEffect(() => {
    void import('./pdf-toolkit').then(setToolkit, () => setToolkit('failed'));
    void cleanupExpiredDrafts().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!toolkit || toolkit === 'failed') return;
    const { PdfPreview } = toolkit;
    async function restore() {
      try {
        const recovered = await LocalDraft.resume<DraftWorkspace>();
        if (!recovered) return;
        const { draft: stored, workspace, sources: savedFiles } = recovered;
        const files = savedFiles.filter((file) => file.id !== workspace.watermarkImageId);
        const savedWatermark = savedFiles.find((file) => file.id === workspace.watermarkImageId);
        const renderer = new PdfPreview();
        try {
          for (const source of files) {
            if (source.kind === 'pdf') await renderer.open(source.id, source.file);
          }
        } catch (error) {
          renderer.destroy();
          stored.close();
          throw error;
        }
        preview.current = renderer;
        setSources(new Map(files.map((source) => [source.id, source])));
        setHistory(workspace.history);
        setMode(workspace.mode);
        setSelected(new Set(workspace.selected));
        setScope(workspace.scope);
        setRanges(workspace.ranges);
        setFormat(workspace.format);
        setImageDpi(workspace.imageDpi ?? DEFAULT_IMAGE_DPI);
        setNumbering(workspace.numbering ?? defaultNumbering);
        setWatermark(workspace.watermark ?? defaultWatermark);
        if (savedWatermark && savedWatermark.kind !== 'pdf') {
          setWatermarkImage({ ...savedWatermark, kind: savedWatermark.kind });
        }
        setName(workspace.name);
        setImageLayout(workspace.imageLayout);
        setImageQuality(workspace.imageQuality);
        setDraft(stored);
      } catch {
        setRestoreFailed(true);
      } finally {
        setRestoreComplete(true);
      }
    }
    void restore();
  }, [toolkit]);

  useEffect(() => {
    if (!draft || changingDraft) return;
    setDraftStatus('saving');
    let active = true;
    const timer = window.setTimeout(() => {
      const snapshot = {
        history, mode, selected: [...selected], scope, ranges, format, name, imageLayout, imageQuality, imageDpi, numbering,
        watermark, watermarkImageId: watermarkImage?.id,
      };
      const files = [...sources.values()];
      if (watermarkImage) files.push(watermarkImage);
      void draft.save(snapshot, files).then(
        () => { if (active) setDraftStatus('saved'); },
        () => { if (active) setDraftStatus('failed'); },
      );
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft, changingDraft, history, mode, selected, scope, ranges, format, name, imageLayout, imageQuality, imageDpi, numbering, watermark, watermarkImage, sources]);

  async function changeDraft(enabled: boolean, clearWorkspace = false) {
    if (changingDraft) return;
    setChangingDraft(true);
    setDraftError(undefined);
    try {
      if (enabled) {
        setDraft(await LocalDraft.start<DraftWorkspace>());
      } else {
        if (draft) await draft.clear();
        else if (restoreFailed) await LocalDraft.discardStored();
        setDraft(undefined);
        setDraftStatus(undefined);
        setRestoreFailed(false);
        if (clearWorkspace) resetWorkspace();
      }
    } catch {
      setDraftError(enabled ? 'unavailable' : 'removeFailed');
    } finally {
      setChangingDraft(false);
    }
  }

  useEffect(() => {
    const syncLocale = () => setLocale(localeFromPath(window.location.pathname));
    window.addEventListener('popstate', syncLocale);
    return () => window.removeEventListener('popstate', syncLocale);
  }, []);

  useEffect(() => {
    const seo = seoFor(locale);
    document.documentElement.lang = locale;
    document.title = seo.title;
    document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href = seo.url;
    for (const [selector, value] of seo.meta) {
      document.querySelector<HTMLMetaElement>(`meta[${selector}]`)!.content = value;
    }
    document.querySelector('#app-schema')!.textContent = JSON.stringify(seo.schema);
  }, [locale]);

  function updatePages(next: PageRef[]) {
    setHistory((current) => ({
      pages: next,
      past: [...current.past.slice(-39), current.pages],
      future: [],
    }));
    setFeedback(undefined);
  }

  function undo() {
    if (!past.length || busy) return;
    setHistory({ pages: past.at(-1)!, past: past.slice(0, -1), future: [pages, ...future] });
    setSelected(new Set());
    setFeedback(undefined);
  }

  function redo() {
    if (!future.length || busy) return;
    setHistory({ pages: future[0], past: [...past, pages], future: future.slice(1) });
    setSelected(new Set());
    setFeedback(undefined);
  }

  function chooseMode(next: Mode) {
    setMode(next);
    setScope(next === 'extract' ? (selectedPages.length ? 'selected' : 'ranges') : 'all');
    setFormat('pdf');
    if (next === 'images') setImageLayout((layout) => layout.paper === 'original' ? { ...layout, paper: 'a4' } : layout);
    setFeedback(undefined);
  }

  async function importFiles(files: File[]) {
    if (!toolsReady || activeJob.current || !files.length) return;
    const job: ActiveJob = { kind: 'import' };
    activeJob.current = job;
    setBusy({ message: (labels) => labels.opening });
    setFeedback(undefined);
    const entries = new Map(sources);
    let usedBytes = [...entries.values()].reduce((sum, item) => sum + item.file.size, 0);
    const newPages: PageRef[] = [];
    const issues: { filename: string; code: ErrorCode }[] = [];
    for (const file of files) {
      const id = crypto.randomUUID();
      try {
        if (file.size > FILE_LIMIT) throw new WorkspaceError('fileLimit');
        if (usedBytes + file.size > SESSION_LIMIT) throw new WorkspaceError('sessionLimit');
        const kind = fileKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
        if (activeJob.current !== job) return;
        if (!kind || (mode === 'images' && kind === 'pdf')) {
          throw new WorkspaceError(mode === 'images' ? 'imagesOnly' : 'invalidFile');
        }
        preview.current ??= new toolkit.PdfPreview();
        const renderer = preview.current;
        let count = 1;
        let hasInteractiveContent = false;
        if (kind === 'pdf') {
          ({ count, hasInteractiveContent } = await renderer.open(id, file));
        } else {
          const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
          const pixels = bitmap.width * bitmap.height;
          bitmap.close();
          if (pixels > 32_000_000) throw new WorkspaceError('imageLimit');
        }
        if (activeJob.current !== job) return;
        if (!count || count + pages.length + newPages.length > PAGE_LIMIT) {
          await renderer.remove(id).catch(() => undefined);
          throw new WorkspaceError('pageLimit');
        }
        usedBytes += file.size;
        entries.set(id, { id, file, kind, hasInteractiveContent });
        for (let index = 0; index < count; index++) {
          newPages.push({ id: `${id}:${index}`, sourceId: id, index, rotation: 0 });
        }
      } catch (error) {
        if (activeJob.current !== job) return;
        issues.push({ filename: file.name, code: error instanceof WorkspaceError ? error.code : 'unreadable' });
      }
    }
    if (activeJob.current !== job) return;
    activeJob.current = null;
    setBusy(undefined);
    if (newPages.length) {
      setSources(entries);
      updatePages([...pages, ...newPages]);
    }
    if (issues.length) {
      setFeedback({ error: true, message: (labels) => {
        const lines = issues.slice(0, 3).map(({ filename, code }) => `${filename} — ${labels.errors[code]}`);
        if (issues.length > 3) lines.push(labels.extraFiles(issues.length - 3));
        return lines.join('\n');
      } });
    }
  }

  function select(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function rotate(ids: Set<string>) {
    updatePages(pages.map((page) => ids.has(page.id) ? { ...page, rotation: (page.rotation + 90) % 360 } : page));
  }

  function sortImagesByName() {
    const byName = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
    const ordered = imagePages.toSorted((first, second) =>
      byName.compare(sources.get(first.sourceId)!.file.name, sources.get(second.sourceId)!.file.name),
    );
    if (ordered.every((page, index) => page === imagePages[index])) return;
    let nextImage = 0;
    updatePages(pages.map((page) => sources.get(page.sourceId)?.kind === 'pdf' ? page : ordered[nextImage++]));
  }

  function remove(ids: Set<string>) {
    updatePages(pages.filter((page) => !ids.has(page.id)));
    setSelected(new Set([...selected].filter((id) => !ids.has(id))));
  }

  function move(id: string, destination: number) {
    const from = pages.findIndex((page) => page.id === id);
    if (busy || from < 0 || destination < 0 || destination >= pages.length || from === destination) return;
    const next = [...pages];
    next.splice(destination, 0, next.splice(from, 1)[0]);
    updatePages(next);
  }

  function onFileDrop(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    fileDragDepth.current = 0;
    setFileHover(false);
    void importFiles([...event.dataTransfer.files]);
  }

  function finishDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    downloadUrls.current.add(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      downloadUrls.current.delete(url);
    }, 30_000);
  }

  function cancelExport() {
    activeJob.current?.cancel?.();
    activeJob.current = null;
    setBusy(undefined);
    setFeedback({ message: (labels) => labels.exportCanceled });
  }

  async function compressSource(file: File, preset: CompressionPreset) {
    if (!toolsReady || activeJob.current) return;
    const controller = new AbortController();
    const job: ActiveJob = { kind: 'compress', cancel: () => controller.abort() };
    activeJob.current = job;
    setFeedback(undefined);
    setBusy({ message: (labels) => labels.compressReading });
    try {
      const result = await runExportWorker(new toolkit.ExportWorker(), { compress: file, preset }, controller.signal, (completed, total) => {
        if (activeJob.current === job) {
          setBusy({ message: (labels) => completed === total ? labels.building : labels.compressProgress(completed, total) });
        }
      });
      if (activeJob.current !== job) return;
      if (result.compression?.status === 'smaller') finishDownload(result.blob, `${filenameStem(file.name)}-compressed.pdf`);
      return result.compression;
    } catch (error) {
      if (activeJob.current !== job) return;
      const code: ErrorCode = error instanceof WorkspaceError ? error.code : 'exportFailed';
      return code;
    } finally {
      if (activeJob.current === job) {
        activeJob.current = null;
        setBusy(undefined);
      }
    }
  }

  function prepareExport() {
    try {
      const groups = exportPageGroups(pages, selectedPages, scope, ranges, format === 'zip');
      const ordered = groups.flat();
      const exportSources = [...new Set(ordered.map((page) => page.sourceId))].map((id) => sources.get(id)!);
      const layoutError = exportSources.some((source) => source.kind !== 'pdf') ? imageLayoutError(imageLayout) : undefined;
      if (layoutError) throw new WorkspaceError(layoutError);
      const numbers = !imageFormat && numbering.enabled ? numberOutputPages(ordered.length, numbering) : undefined;
      const marked = !imageFormat && watermark.enabled ? watermarkPages(ordered.length, watermark, watermarkImage) : undefined;
      return { groups, ordered, exportSources, numbers, marked };
    } catch (error) {
      const code = error instanceof WorkspaceError ? error.code : 'exportFailed';
      const pageCount = String(pages.length);
      setFeedback({ error: true, message: (labels) => labels.errors[code].replace('{pages}', pageCount) });
      return;
    }

  }

  async function chooseWatermarkImage(file: File) {
    if (activeJob.current) return;
    const job: ActiveJob = { kind: 'import' };
    activeJob.current = job;
    setFeedback(undefined);
    setBusy({ message: (labels) => labels.opening });
    try {
      const image = await readWatermarkImage(file);
      if (activeJob.current === job) setWatermarkImage(image);
    } catch (error) {
      if (activeJob.current === job) {
        const code = error instanceof WorkspaceError ? error.code : 'watermarkImage';
        setFeedback({ error: true, message: (labels) => labels.errors[code] });
      }
    } finally {
      if (activeJob.current === job) {
        activeJob.current = null;
        setBusy(undefined);
      }
    }
  }

  async function previewPdfExport() {
    if (activeJob.current || !canExport) return;
    setFeedback(undefined);
    const prepared = prepareExport();
    if (!prepared) return;
    const next: OutputPreview = { pages: prepared.ordered, numbers: prepared.numbers, index: 0 };
    if (!prepared.marked) {
      setOutputPreview(next);
      return;
    }
    const job: ActiveJob = { kind: 'preview' };
    activeJob.current = job;
    setBusy({ message: (labels) => labels.preparingWatermark });
    try {
      const image = await renderWatermark(watermark, watermarkImage);
      if (activeJob.current === job) {
        setOutputPreview({ ...next, watermark: { image, placement: watermark, pages: prepared.marked } });
      }
    } catch {
      if (activeJob.current === job) setFeedback({ error: true, message: (labels) => labels.errors.watermarkRender });
    } finally {
      if (activeJob.current === job) {
        activeJob.current = null;
        setBusy(undefined);
      }
    }
  }

  async function exportWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!toolsReady || activeJob.current || !canExport) return;
    setFeedback(undefined);
    const prepared = prepareExport();
    if (!prepared) return;
    const { groups, ordered, exportSources, numbers, marked } = prepared;
    const zip = format === 'zip';
    const stem = filenameStem(imageFormat ? name.replace(/\.(png|jpe?g)$/i, '') : name);
    const controller = new AbortController();
    const job: ActiveJob = { kind: 'export', cancel: () => controller.abort() };
    activeJob.current = job;
    setBusy({ message: (labels) => labels.building });

    const progress = (completed: number, total: number) => {
      if (activeJob.current === job) {
        setBusy({ message: (labels) => completed === total ? labels.packaging : labels.progress(completed, total) });
      }
    };
    const inWorker = (request: ExportRequest) => {
      let worker: Worker;
      try {
        worker = new toolkit.ExportWorker();
      } catch {
        throw new WorkspaceError('startExport');
      }
      return runExportWorker(worker, request, controller.signal, progress).then(({ blob }) => blob);
    };
    try {
      let filename = `${stem}.${format}`;
      let blob: Blob;
      if (imageFormat) {
        const images = await exportPageImages(ordered, sources, preview.current!, {
          format: imageFormat, dpi: imageDpi, filename: stem, layout: imageLayout,
        }, controller.signal, progress);
        if (images.length === 1) {
          [blob] = images;
        } else {
          blob = await inWorker({ images });
          filename = `${stem}.zip`;
        }
      } else {
        let overlay: WatermarkExport | undefined;
        if (marked) {
          setBusy({ message: (labels) => labels.preparingWatermark });
          const canvas = await renderWatermark(watermark, watermarkImage);
          controller.signal.throwIfAborted();
          const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
          controller.signal.throwIfAborted();
          if (!image) throw new WorkspaceError('watermarkRender');
          overlay = { image, pages: marked, position: watermark.position, opacity: watermark.opacity };
        }
        blob = await inWorker({ groups, sources: exportSources, imageLayout, imageQuality, name: stem, zip, pageNumbers: numbers, watermark: overlay });
      }
      if (activeJob.current !== job) return;
      finishDownload(blob, filename);
      setFeedback({ message: (labels) => labels.success(blob.size) });
    } catch (error) {
      if (activeJob.current !== job) return;
      const code = error instanceof WorkspaceError ? error.code : 'exportFailed';
      setFeedback({ error: true, message: (labels) => labels.errors[code] });
    } finally {
      if (activeJob.current === job) {
        activeJob.current = null;
        setBusy(undefined);
      }
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand"><span className="brand-mark"><FileText size={22} /></span><span>Frond<span className="brand-pdf">PDF</span></span></div>
          <div className="top-actions">
            <span className="privacy-badge"><ShieldCheck size={16} /> {text.onDevice}</span>
            <nav className="language-switch" aria-label={text.language}>
              {(Object.keys(localePaths) as Locale[]).map((language) => (
                <a
                  key={language}
                  href={localePaths[language]}
                  hrefLang={language}
                  lang={language}
                  aria-label={language === 'en' ? 'English' : 'Tiếng Việt'}
                  aria-current={locale === language ? 'page' : undefined}
                  onClick={(event) => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    if (locale === language) return;
                    window.history.pushState(null, '', localePaths[language]);
                    setLocale(language);
                  }}
                >{language.toUpperCase()}</a>
              ))}
            </nav>
            <button className="icon-button help-button" type="button" aria-label={text.settings} onClick={() => setShowSettings(true)}><Settings size={19} /></button>
            <button className="icon-button help-button" type="button" aria-label={text.help} onClick={() => setShowHelp(true)}><CircleHelp size={21} /></button>
          </div>
        </div>
      </header>

      <main className="workspace-layout">
        <aside className="sidebar">
          <h2>{text.toolsTitle}</h2>
          <nav aria-label={text.toolsLabel}>
            {options.map(({ id, icon: Icon }) => (
              <button type="button" key={id} className={`nav-item ${mode === id ? 'active' : ''}`} aria-pressed={mode === id} disabled={Boolean(busy)} onClick={() => chooseMode(id)}>
                <Icon size={18} />
                <span><strong>{text.tools[id][0]}</strong><small>{text.tools[id][1]}</small></span>
              </button>
            ))}
          </nav>
          <div className="session-note">
            <LockKeyhole size={17} />
            <div>
              <strong>{text.privateSession}</strong>
              <p>{draft ? text.draftOnDevice : text.tabOnly}</p>
            </div>
          </div>
          <button className="text-button clear-button" type="button" disabled={changingDraft || (!sources.size && !busy && !draft && !restoreFailed)}
            onClick={() => { setDraftError(undefined); setConfirmClear(true); }}><Trash2 size={16} /> {text.clearSession}</button>
        </aside>

        <section
          className="workspace"
          aria-labelledby="workspace-title"
          onDragEnter={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            fileDragDepth.current++;
            setFileHover(true);
          }}
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
          onDragLeave={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
            if (fileDragDepth.current === 0) setFileHover(false);
          }}
          onDrop={onFileDrop}
        >
          <div className="workspace-heading">
            <div>
              <h1 id="workspace-title">{heading}</h1>
              <p>{lead}</p>
            </div>
            {pages.length > 0 && <button type="button" className="button secondary heading-add" disabled={!toolsReady || Boolean(busy)} onClick={() => input.current?.click()}><Plus size={18} /> {text.addFiles}</button>}
          </div>

          <input
            ref={input}
            aria-label={text.fileInput}
            type="file"
            multiple
            hidden
            disabled={!toolsReady}
            accept={mode === 'images' ? '.jpg,.jpeg,.png,image/jpeg,image/png' : '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'}
            onChange={(event) => {
              const files = [...(event.currentTarget.files ?? [])];
              event.currentTarget.value = '';
              void importFiles(files);
            }}
          />

          <div className={`work-card ${fileHover ? 'file-hover' : ''}`}>
            <div className="work-card-header">
              <h2><Layers3 size={17} /> {text.pages} <span className="page-count">{pages.length}</span></h2>
              <div className="history-actions">
                <button type="button" className="icon-button" title={text.undo} aria-label={text.undo} disabled={!past.length || Boolean(busy)} onClick={undo}><Undo2 size={18} /></button>
                <button type="button" className="icon-button" title={text.redo} aria-label={text.redo} disabled={!future.length || Boolean(busy)} onClick={redo}><RotateCcw className="flipped" size={17} /></button>
              </div>
            </div>

            {!pages.length ? (
              <div className="drop-zone">
                <div className="drop-art" aria-hidden="true">
                  <span className="art-document art-image"><FileImage size={31} strokeWidth={1.4} /></span>
                  <span className="art-document art-pdf"><FileText size={33} strokeWidth={1.6} /><span>PDF</span></span>
                  <span className="art-plus"><Plus size={16} strokeWidth={2.6} /></span>
                </div>
                <h3>{fileHover ? text.drop : text.drag}</h3>
                <p>{mode === 'images' ? text.imagesOnly : text.accepted} · {text.maxFile}</p>
                <button type="button" className="button primary" disabled={!toolsReady || Boolean(busy)} onClick={() => input.current?.click()}><Plus size={18} /> {text.chooseFiles}</button>
                {!toolsReady && <p className="toolkit-status" role={toolkit === 'failed' ? 'alert' : 'status'}>
                  {toolkit === 'failed' ? text.toolsUnavailable : toolkit ? text.restoringDraft : text.loadingTools}
                </p>}
              </div>
            ) : (
              <>
                <div className="selection-toolbar">
                  <label className="check-label">
                    <input type="checkbox" checked={selectedPages.length === pages.length} disabled={Boolean(busy)} onChange={(event) => setSelected(event.target.checked ? new Set(pages.map((page) => page.id)) : new Set())} />
                    {selectedPages.length ? text.selectedCount(selectedPages.length) : text.selectAll}
                  </label>
                  <div className="selection-actions">
                    {imagePages.length > 1 && (
                      <button type="button" className="text-button" disabled={Boolean(busy)} title={text.sortImagesLabel}
                        aria-label={text.sortImagesLabel} onClick={sortImagesByName}>
                        <ArrowDownAZ size={16} /> {text.sortImages}
                      </button>
                    )}
                    <button type="button" className="text-button" disabled={!selectedPages.length || Boolean(busy)} onClick={() => rotate(selected)}><RotateCw size={16} /> {text.rotate}</button>
                    <button type="button" className="text-button" disabled={!selectedPages.length || Boolean(busy)} onClick={() => remove(selected)}><Trash2 size={16} /> {text.remove}</button>
                  </div>
                </div>
                <ol className="page-grid">
                  {pages.map((page, index) => {
                    const source = sources.get(page.sourceId)!;
                    return (
                      <li key={page.id} className={`page-card ${selected.has(page.id) ? 'selected' : ''} ${dropPage === page.id ? 'drop-target' : ''}`}
                        onDragOver={(event) => {
                          if (busy || !event.dataTransfer.types.includes(PAGE_DRAG)) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                          setDropPage(page.id);
                        }}
                        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropPage(undefined); }}
                        onDrop={(event) => {
                          const from = event.dataTransfer.getData(PAGE_DRAG);
                          if (!from) return;
                          event.preventDefault();
                          setDropPage(undefined);
                          move(from, index);
                        }}
                      >
                        <div className="page-card-top">
                          <label className="check-label">
                            <input type="checkbox" aria-label={text.selectPage(index + 1)} checked={selected.has(page.id)} disabled={Boolean(busy)} onChange={() => select(page.id)} />
                            <span>{index + 1}</span>
                          </label>
                          <span className="drag-handle" title={text.dragHandle} draggable={!busy}
                            onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(PAGE_DRAG, page.id); }}
                            onDragEnd={() => setDropPage(undefined)}
                          ><GripVertical size={17} /></span>
                        </div>
                        <button type="button" className="thumbnail-button" aria-label={text.previewPage(index + 1)} onClick={() => setPreviewId(page.id)}>
                          <PagePreview page={page} source={source} renderer={preview.current!} unavailableLabel={text.unavailablePreview}
                            imageLayout={source.kind === 'pdf' ? undefined : imageLayout} />
                        </button>
                        <div className="page-caption" title={source.file.name}>{source.file.name}</div>
                        <div className="page-actions">
                          <button type="button" className="icon-button" title={text.moveEarlier} aria-label={text.movePageEarlier(index + 1)} disabled={index === 0 || Boolean(busy)} onClick={() => move(page.id, index - 1)}><ArrowLeft size={15} /></button>
                          <button type="button" className="icon-button" title={text.moveLater} aria-label={text.movePageLater(index + 1)} disabled={index === pages.length - 1 || Boolean(busy)} onClick={() => move(page.id, index + 1)}><ArrowRight size={15} /></button>
                          <button type="button" className="icon-button" title={text.rotateDegrees} aria-label={text.rotatePage(index + 1)} disabled={Boolean(busy)} onClick={() => rotate(new Set([page.id]))}><RotateCw size={15} /></button>
                          <button type="button" className="icon-button" title={text.remove} aria-label={text.removePage(index + 1)} disabled={Boolean(busy)} onClick={() => remove(new Set([page.id]))}><X size={16} /></button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
            {feedback && <div className={`feedback ${feedback.error ? 'feedback-error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.error ? <CircleHelp size={17} /> : <Check size={17} />}<span>{feedback.message(text)}</span></div>}
            <div className="work-card-footer">
              <File size={15} /> {text.sourceCount(currentSources.size)} <span aria-hidden="true">·</span> {text.pageCount(pages.length)}
              {draft && draftMessage && <span className="draft-status" role="status">{draftMessage}</span>}
              {restoreFailed && <button type="button" className="text-button" onClick={() => setShowSettings(true)}>{text.restoreFailed}</button>}
            </div>
          </div>
        </section>

        <aside className="export-panel" aria-labelledby="export-title">
          <div className="export-heading">
            <span className="export-symbol"><Download size={20} /></span>
            <div><h2 id="export-title">{imageFormat ? text.exportImagesTitle : text.exportTitle}</h2><p>{text.exportSubtitle}</p></div>
          </div>
          <form onSubmit={exportWorkspace} noValidate>
            <fieldset disabled={Boolean(busy)}>
              <label className="field">{text.filename}
                <span className="filename-field"><input value={name} maxLength={124} onChange={(event) => setName(event.target.value)} />{!imageFormat && <span>.{format}</span>}</span>
              </label>
              <label className="field">{text.exportPages}
                <span className="select-field">
                  <select value={scope} onChange={(event) => setScope(event.target.value as ExportScope)}>
                    <option value="all">{text.allPages}</option>
                    <option value="selected">{text.chosenPages(selectedPages.length)}</option>
                    <option value="ranges">{text.enterRanges}</option>
                  </select>
                  <ChevronDown size={16} />
                </span>
              </label>
              {scope === 'ranges' && (
                <label className="field">{format === 'zip' ? text.groups : text.ranges}
                  <textarea rows={format === 'zip' ? 3 : 2} value={ranges} placeholder={format === 'zip' ? '1–3; 4–6; 7, 9' : '1–3, 7, 10–12'} onChange={(event) => setRanges(event.target.value)} />
                  <small>{format === 'zip' ? text.groupHint : text.rangeHint}</small>
                </label>
              )}
              <label className="field">{text.format}
                <span className="select-field">
                  <select value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)}>
                    <option value="pdf">{text.singlePdf}</option>
                    <option value="zip">{scope === 'ranges' ? text.zipGroups : text.zipPages}</option>
                    <option value="png">PNG</option>
                    <option value="jpg">JPG</option>
                  </select>
                  <ChevronDown size={16} />
                </span>
              </label>
              {imageFormat && <label className="field">{text.imageResolution}
                <span className="select-field">
                  <select value={imageDpi} onChange={(event) => setImageDpi(Number(event.target.value))}>
                    {IMAGE_DPI_OPTIONS.map((dpi) => <option key={dpi} value={dpi}>{dpi} DPI</option>)}
                  </select>
                  <ChevronDown size={16} />
                </span>
                <small>{text.multipleImagesZip}</small>
              </label>}
              {hasImages && <ImageExportSettings text={text} layout={imageLayout} quality={imageQuality}
                showQuality={!imageFormat} onLayoutChange={setImageLayout} onQualityChange={setImageQuality} />}
              {!imageFormat && pages.length > 0 && <>
                <PageNumberSettings text={text} options={numbering} onChange={setNumbering} />
                <WatermarkSettings text={text} options={watermark} imageName={watermarkImage?.file.name} onChange={setWatermark}
                  onImage={(file) => void chooseWatermarkImage(file)} onRemoveImage={() => setWatermarkImage(undefined)} />
                {(numbering.enabled || watermark.enabled) && <button type="button" className="button secondary"
                  disabled={!canExport} onClick={() => void previewPdfExport()}>
                  {numbering.enabled && watermark.enabled ? text.previewPdfExport : watermark.enabled ? text.previewWatermark : text.previewNumbers}
                </button>}
              </>}
            </fieldset>
            {hasInteractiveContent && <p className="export-notice">{text.interactiveNotice}</p>}
            <button className="button primary download-button" type="submit" disabled={!canExport}><Download size={18} /> {imageFormat ? text.downloadImages : format === 'zip' ? text.downloadZip : text.downloadPdf}</button>
            {busy && activeJob.current?.kind !== 'compress' && <p className="export-progress" role="status">{busy.message(text)}</p>}
            {busy && activeJob.current?.kind === 'export' && (
              <button className="text-button cancel-export" type="button" onClick={cancelExport}>{text.cancelExport}</button>
            )}
          </form>
          <div className="export-privacy"><LockKeyhole size={15} /> {text.exportPrivacy}</div>
          {pdfSources.length > 0 && <CompressionPanel text={text} sources={pdfSources} disabled={!toolsReady || Boolean(busy)}
            progress={activeJob.current?.kind === 'compress' ? busy?.message(text) : undefined}
            onCompress={compressSource} onCancel={cancelExport} />}
        </aside>
      </main>

      <footer className="site-footer"><span>FrondPDF</span><button type="button" className="text-button" onClick={() => setShowHelp(true)}>{text.howTo}</button></footer>

      {showSettings && <Dialog closeLabel={text.close} title={text.settings} close={() => { setDraftError(undefined); setShowSettings(false); }}>
        <label className="check-label draft-toggle">
          <input type="checkbox" checked={Boolean(draft)} disabled={!toolsReady || changingDraft || Boolean(busy) || restoreFailed}
            aria-describedby="draft-setting-notice"
            onChange={(event) => void changeDraft(event.target.checked)} />
          {text.keepDraft}
        </label>
        <div id="draft-setting-notice">
          {text.draftNotes.map((note) => <p key={note}>{note}</p>)}
        </div>
        {changingDraft && <p role="status">{text.draftChanging}</p>}
        {!changingDraft && draftMessage && <p>{draftMessage}</p>}
        {restoreFailed && <p>{text.restoreFailed}</p>}
        {draftError && <p role="alert">{text.draftErrors[draftError]}</p>}
        {restoreFailed && <button type="button" className="button secondary" disabled={changingDraft}
          onClick={() => void changeDraft(false)}>{text.clearStoredDraft}</button>}
      </Dialog>}

      {showHelp && <Dialog closeLabel={text.close} title={text.howTo} close={() => setShowHelp(false)}>
        <ol className="help-list">
          {text.helpSteps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        <p>{text.helpSession}</p>
        <p>{text.helpLimits}</p>
      </Dialog>}

      {confirmClear && <Dialog closeLabel={text.close} title={text.clearQuestion} close={() => setConfirmClear(false)}>
        <p>{draft || restoreFailed ? text.clearDraftNotice : text.clearNotice}</p>
        {changingDraft && <p role="status">{text.draftChanging}</p>}
        {draftError && <p role="alert">{text.draftErrors[draftError]}</p>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={changingDraft} onClick={() => setConfirmClear(false)}>{text.goBack}</button>
          <button type="button" className="button danger" disabled={changingDraft} onClick={() => void changeDraft(false, true)}><Trash2 size={17} /> {text.clearSession}</button>
        </div>
      </Dialog>}

      {previewPage && <Dialog closeLabel={text.close} title={text.previewPosition(previewIndex + 1, pages.length)} close={() => setPreviewId(undefined)}>
        <PagePreview key={previewPage.id} page={previewPage} source={sources.get(previewPage.sourceId)!} renderer={preview.current!}
          unavailableLabel={text.unavailablePreview} imageLayout={imageLayout} large />
        <div className="dialog-actions preview-navigation">
          <button type="button" className="button secondary" disabled={previewIndex === 0} onClick={() => setPreviewId(pages[previewIndex - 1].id)}><ArrowUp size={16} /> {text.previousPage}</button>
          <button type="button" className="button secondary" disabled={previewIndex === pages.length - 1} onClick={() => setPreviewId(pages[previewIndex + 1].id)}>{text.nextPage} <ArrowDown size={16} /></button>
        </div>
      </Dialog>}
      {outputPreview && <Dialog closeLabel={text.close} title={text.numberPreviewTitle(outputPreview.index + 1, outputPreview.pages.length)}
        close={() => setOutputPreview(undefined)}>
        <PagePreview key={outputPreview.index} page={outputPreview.pages[outputPreview.index]}
          source={sources.get(outputPreview.pages[outputPreview.index].sourceId)!} renderer={preview.current!}
          unavailableLabel={text.unavailablePreview} imageLayout={imageLayout} pageNumber={outputPreview.numbers?.[outputPreview.index]}
          watermark={outputPreview.watermark?.pages.includes(outputPreview.index) ? outputPreview.watermark : undefined} large />
        <div className="dialog-actions preview-navigation">
          <button type="button" className="button secondary" disabled={outputPreview.index === 0}
            onClick={() => setOutputPreview({ ...outputPreview, index: outputPreview.index - 1 })}><ArrowUp size={16} /> {text.previousPage}</button>
          <button type="button" className="button secondary" disabled={outputPreview.index === outputPreview.pages.length - 1}
            onClick={() => setOutputPreview({ ...outputPreview, index: outputPreview.index + 1 })}>{text.nextPage} <ArrowDown size={16} /></button>
        </div>
      </Dialog>}
    </div>
  );
}
