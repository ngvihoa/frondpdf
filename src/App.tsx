import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, CircleHelp,
  Download, File, FileImage, FileText, GripVertical, Layers3, LockKeyhole,
  Plus, RotateCcw, RotateCw, Scissors, ShieldCheck, Trash2, Undo2, X,
} from 'lucide-react';
import { PagePreview } from './PagePreview';
import { PdfPreview } from './pdf-preview';
import { fileKind, filenameStem, parseRanges, type PageRef, type PaperSize, type SourceFile } from './pages';
import ExportWorker from './export-worker?worker&inline';
import type { ExportRequest, ExportResponse } from './export-worker';

type Mode = 'workspace' | 'extract' | 'images';
type Scope = 'all' | 'selected' | 'ranges';
type Entry = SourceFile & { hasInteractiveContent?: boolean };
type History = { pages: PageRef[]; past: PageRef[][]; future: PageRef[][] };
type Feedback = { message: string; error?: boolean };
type ActiveJob = { kind: 'import' | 'export'; cancel?: () => void };

const EMPTY: History = { pages: [], past: [], future: [] };
const FILE_LIMIT = 60 * 1024 * 1024;
const SESSION_LIMIT = 150 * 1024 * 1024;
const PAGE_LIMIT = 600;
const PAGE_DRAG = 'application/x-frondpdf-page';

const options = [
  { id: 'workspace', icon: Layers3, label: 'Sắp xếp PDF', description: 'Gộp, đổi thứ tự và xoay trang' },
  { id: 'extract', icon: Scissors, label: 'Tách & trích trang', description: 'Xuất các trang bạn cần' },
  { id: 'images', icon: FileImage, label: 'Ảnh thành PDF', description: 'Tạo PDF từ ảnh JPG hoặc PNG' },
] as const;

function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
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
          <button type="button" className="icon-button" aria-label="Đóng" onClick={close}><X size={20} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function App() {
  const [mode, setMode] = useState<Mode>('workspace');
  const [history, setHistory] = useState<History>(EMPTY);
  const [sources, setSources] = useState(new Map<string, Entry>());
  const [selected, setSelected] = useState(new Set<string>());
  const [scope, setScope] = useState<Scope>('all');
  const [ranges, setRanges] = useState('');
  const [format, setFormat] = useState<'pdf' | 'zip'>('pdf');
  const [paper, setPaper] = useState<PaperSize>('original');
  const [name, setName] = useState('tai-lieu');
  const [feedback, setFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState('');
  const [fileHover, setFileHover] = useState(false);
  const [dropPage, setDropPage] = useState<string>();
  const [previewId, setPreviewId] = useState<string>();
  const [showHelp, setShowHelp] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<PdfPreview | null>(null);
  const activeJob = useRef<ActiveJob | null>(null);
  const downloadUrls = useRef(new Set<string>());
  const fileDragDepth = useRef(0);
  const { pages, past, future } = history;
  const selectedPages = pages.filter((page) => selected.has(page.id));
  const currentSources = new Set(pages.map((page) => page.sourceId));
  const hasImages = pages.some((page) => sources.get(page.sourceId)?.kind !== 'pdf');
  const hasInteractiveContent = [...currentSources].some((id) => sources.get(id)?.hasInteractiveContent);
  const previewPage = pages.find((page) => page.id === previewId);
  const previewIndex = previewPage ? pages.indexOf(previewPage) : -1;
  const canExport = !busy && pages.length > 0 && (scope !== 'selected' || selectedPages.length > 0);

  function clearSession() {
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
    setBusy('');
    setMode('workspace');
    setScope('all');
    setRanges('');
    setFormat('pdf');
    setPaper('original');
    setName('tai-lieu');
    setFeedback(undefined);
    setFileHover(false);
    setDropPage(undefined);
    setConfirmClear(false);
    setShowHelp(false);
  }

  useEffect(() => {
    window.addEventListener('pagehide', clearSession);
    return () => window.removeEventListener('pagehide', clearSession);
  }, []);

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
    if (next === 'images') setPaper('a4');
    setFeedback(undefined);
  }

  async function importFiles(files: File[]) {
    if (activeJob.current || !files.length) return;
    const job: ActiveJob = { kind: 'import' };
    activeJob.current = job;
    setBusy('Đang mở tệp…');
    setFeedback(undefined);
    const entries = new Map(sources);
    let usedBytes = [...entries.values()].reduce((sum, item) => sum + item.file.size, 0);
    const newPages: PageRef[] = [];
    const issues: string[] = [];
    for (const file of files) {
      const id = crypto.randomUUID();
      try {
        if (file.size > FILE_LIMIT) throw new Error('Vượt giới hạn 60 MB mỗi tệp.');
        if (usedBytes + file.size > SESSION_LIMIT) throw new Error('Vượt giới hạn 150 MB mỗi phiên.');
        const kind = fileKind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
        if (activeJob.current !== job) return;
        if (!kind || (mode === 'images' && kind === 'pdf')) {
          throw new Error(mode === 'images' ? 'Chọn ảnh JPG hoặc PNG.' : 'Chọn tệp PDF, JPG hoặc PNG.');
        }
        preview.current ??= new PdfPreview();
        const renderer = preview.current;
        let count = 1;
        let hasInteractiveContent = false;
        if (kind === 'pdf') {
          ({ count, hasInteractiveContent } = await renderer.open(id, file));
        } else {
          const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
          const pixels = bitmap.width * bitmap.height;
          bitmap.close();
          if (pixels > 32_000_000) throw new Error('Ảnh vượt quá 32 megapixel.');
        }
        if (activeJob.current !== job) return;
        if (!count || count + pages.length + newPages.length > PAGE_LIMIT) {
          await renderer.remove(id).catch(() => undefined);
          throw new Error('Phiên hỗ trợ tối đa 600 trang.');
        }
        usedBytes += file.size;
        entries.set(id, { id, file, kind, hasInteractiveContent });
        for (let index = 0; index < count; index++) {
          newPages.push({ id: `${id}:${index}`, sourceId: id, index, rotation: 0 });
        }
      } catch (error) {
        if (activeJob.current !== job) return;
        const detail = error instanceof Error ? error.message : '';
        const known = ['Vượt', 'PDF này', 'Ảnh vượt', 'Phiên hỗ trợ', 'Chọn'].some((prefix) => detail.startsWith(prefix));
        issues.push(`${file.name} — ${known ? detail : 'Không đọc được tệp. Tệp có thể bị hỏng.'}`);
      }
    }
    if (activeJob.current !== job) return;
    activeJob.current = null;
    setBusy('');
    if (newPages.length) {
      setSources(entries);
      updatePages([...pages, ...newPages]);
    }
    if (issues.length) {
      const extra = issues.length > 3 ? `\nCòn ${issues.length - 3} tệp chưa được thêm.` : '';
      setFeedback({ error: true, message: issues.slice(0, 3).join('\n') + extra });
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

  function exportPdf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeJob.current || !canExport) return;
    setFeedback(undefined);
    const zip = format === 'zip';
    const stem = filenameStem(name);
    let groups: PageRef[][];
    try {
      if (scope === 'ranges') {
        if (zip) {
          const chunks = ranges.split(/[;\n]/).filter((group) => group.trim());
          if (!chunks.length) throw new Error('Nhập ít nhất một nhóm trang.');
          if (chunks.length > 50) throw new Error('Mỗi tệp ZIP hỗ trợ tối đa 50 nhóm trang.');
          groups = chunks.map((group) => parseRanges(group, pages.length).map((i) => pages[i]));
          if (groups.reduce((count, group) => count + group.length, 0) > PAGE_LIMIT) {
            throw new Error('Mỗi lần xuất hỗ trợ tối đa 600 trang, tính cả trang lặp giữa các nhóm.');
          }
        } else {
          groups = [parseRanges(ranges, pages.length).map((i) => pages[i])];
        }
      } else {
        const chosen = scope === 'selected' ? selectedPages : pages;
        groups = zip ? chosen.map((page) => [page]) : [chosen];
      }
    } catch (error) {
      setFeedback({ error: true, message: (error as Error).message });
      return;
    }

    const ids = new Set(groups.flat().map((page) => page.sourceId));
    const request: ExportRequest = { groups, sources: [...ids].map((id) => sources.get(id)!), paper, name: stem, zip };
    let worker: Worker;
    try {
      worker = new ExportWorker();
    } catch {
      setFeedback({ error: true, message: 'Trình duyệt không khởi tạo được bộ xuất PDF.' });
      return;
    }
    const job: ActiveJob = { kind: 'export', cancel: () => worker.terminate() };
    activeJob.current = job;
    setBusy('Đang tạo tệp…');

    function finish(result: Feedback) {
      worker.terminate();
      activeJob.current = null;
      setBusy('');
      setFeedback(result);
    }

    worker.onmessage = ({ data }: MessageEvent<ExportResponse>) => {
      if (activeJob.current !== job) return;
      if (data.type === 'progress') {
        setBusy(data.completed === data.total ? 'Đang đóng gói tệp…' : `Đang xử lý ${data.completed}/${data.total} trang…`);
      } else if (data.type === 'complete') {
        finishDownload(data.blob, `${stem}.${format}`);
        finish({ message: 'Tệp đã được tạo. Kiểm tra mục tải xuống của trình duyệt.' });
      } else {
        finish({ error: true, message: data.message });
      }
    };
    worker.onerror = () => {
      if (activeJob.current === job) finish({ error: true, message: 'Không thể khởi động bộ xuất PDF.' });
    };
    worker.postMessage(request);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand"><span className="brand-mark"><FileText size={22} /></span><span>Frond<span className="brand-pdf">PDF</span></span></div>
          <div className="top-actions">
            <span className="privacy-badge"><ShieldCheck size={16} /> Xử lý trên thiết bị</span>
            <button className="icon-button help-button" type="button" aria-label="Trợ giúp" onClick={() => setShowHelp(true)}><CircleHelp size={21} /></button>
          </div>
        </div>
      </header>

      <main className="workspace-layout">
        <aside className="sidebar">
          <h2>Công cụ</h2>
          <nav aria-label="Công cụ PDF">
            {options.map(({ id, icon: Icon, label, description }) => (
              <button type="button" key={id} className={`nav-item ${mode === id ? 'active' : ''}`} aria-pressed={mode === id} disabled={Boolean(busy)} onClick={() => chooseMode(id)}>
                <Icon size={18} />
                <span><strong>{label}</strong><small>{description}</small></span>
              </button>
            ))}
          </nav>
          <div className="session-note">
            <LockKeyhole size={17} />
            <div><strong>Phiên riêng tư</strong><p>Tệp và thao tác chỉ tồn tại trong tab này.</p></div>
          </div>
          <button className="text-button clear-button" type="button" disabled={!sources.size && !busy} onClick={() => setConfirmClear(true)}><Trash2 size={16} /> Xóa phiên</button>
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
              <h1 id="workspace-title">{mode === 'workspace' ? 'Sắp xếp PDF' : options.find((item) => item.id === mode)?.label}</h1>
              <p>{mode === 'workspace' ? 'Gộp tài liệu, sắp xếp trang và xuất PDF ngay trong trình duyệt.' : mode === 'extract' ? 'Chọn các trang hoặc nhập khoảng trang để tách từ tài liệu.' : 'Sắp xếp ảnh JPG, PNG và tải xuống dưới dạng PDF.'}</p>
            </div>
            {pages.length > 0 && <button type="button" className="button secondary heading-add" disabled={Boolean(busy)} onClick={() => input.current?.click()}><Plus size={18} /> Thêm tệp</button>}
          </div>

          <input
            ref={input}
            aria-label="Chọn tệp để mở"
            type="file"
            multiple
            hidden
            accept={mode === 'images' ? '.jpg,.jpeg,.png,image/jpeg,image/png' : '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'}
            onChange={(event) => {
              const files = [...(event.currentTarget.files ?? [])];
              event.currentTarget.value = '';
              void importFiles(files);
            }}
          />

          <div className={`work-card ${fileHover ? 'file-hover' : ''}`}>
            <div className="work-card-header">
              <h2><Layers3 size={17} /> Các trang <span className="page-count">{pages.length}</span></h2>
              <div className="history-actions">
                <button type="button" className="icon-button" title="Hoàn tác" aria-label="Hoàn tác" disabled={!past.length || Boolean(busy)} onClick={undo}><Undo2 size={18} /></button>
                <button type="button" className="icon-button" title="Làm lại" aria-label="Làm lại" disabled={!future.length || Boolean(busy)} onClick={redo}><RotateCcw className="flipped" size={17} /></button>
              </div>
            </div>

            {!pages.length ? (
              <div className="drop-zone">
                <div className="drop-art" aria-hidden="true">
                  <span className="art-document art-image"><FileImage size={31} strokeWidth={1.4} /></span>
                  <span className="art-document art-pdf"><FileText size={33} strokeWidth={1.6} /><span>PDF</span></span>
                  <span className="art-plus"><Plus size={16} strokeWidth={2.6} /></span>
                </div>
                <h3>{fileHover ? 'Thả tệp để mở' : 'Kéo thả tệp vào đây'}</h3>
                <p>{mode === 'images' ? 'JPG và PNG' : 'PDF, JPG và PNG'} · Tối đa 60 MB mỗi tệp</p>
                <button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => input.current?.click()}><Plus size={18} /> Chọn tệp</button>
              </div>
            ) : (
              <>
                <div className="selection-toolbar">
                  <label className="check-label">
                    <input type="checkbox" checked={selectedPages.length === pages.length} disabled={Boolean(busy)} onChange={(event) => setSelected(event.target.checked ? new Set(pages.map((page) => page.id)) : new Set())} />
                    {selectedPages.length ? `Đã chọn ${selectedPages.length} trang` : 'Chọn tất cả'}
                  </label>
                  <div className="selection-actions">
                    <button type="button" className="text-button" disabled={!selectedPages.length || Boolean(busy)} onClick={() => rotate(selected)}><RotateCw size={16} /> Xoay</button>
                    <button type="button" className="text-button" disabled={!selectedPages.length || Boolean(busy)} onClick={() => remove(selected)}><Trash2 size={16} /> Xóa</button>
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
                            <input type="checkbox" aria-label={`Chọn trang ${index + 1}`} checked={selected.has(page.id)} disabled={Boolean(busy)} onChange={() => select(page.id)} />
                            <span>{index + 1}</span>
                          </label>
                          <span className="drag-handle" title="Kéo để đổi thứ tự" draggable={!busy}
                            onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(PAGE_DRAG, page.id); }}
                            onDragEnd={() => setDropPage(undefined)}
                          ><GripVertical size={17} /></span>
                        </div>
                        <button type="button" className="thumbnail-button" aria-label={`Xem trước trang ${index + 1}`} onClick={() => setPreviewId(page.id)}>
                          <PagePreview page={page} source={source} renderer={preview.current!} />
                        </button>
                        <div className="page-caption" title={source.file.name}>{source.file.name}</div>
                        <div className="page-actions">
                          <button type="button" className="icon-button" title="Đưa về trước" aria-label={`Đưa trang ${index + 1} về trước`} disabled={index === 0 || Boolean(busy)} onClick={() => move(page.id, index - 1)}><ArrowLeft size={15} /></button>
                          <button type="button" className="icon-button" title="Đưa về sau" aria-label={`Đưa trang ${index + 1} về sau`} disabled={index === pages.length - 1 || Boolean(busy)} onClick={() => move(page.id, index + 1)}><ArrowRight size={15} /></button>
                          <button type="button" className="icon-button" title="Xoay 90°" aria-label={`Xoay trang ${index + 1}`} disabled={Boolean(busy)} onClick={() => rotate(new Set([page.id]))}><RotateCw size={15} /></button>
                          <button type="button" className="icon-button" title="Xóa trang" aria-label={`Xóa trang ${index + 1}`} disabled={Boolean(busy)} onClick={() => remove(new Set([page.id]))}><X size={16} /></button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
            {feedback && <div className={`feedback ${feedback.error ? 'feedback-error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.error ? <CircleHelp size={17} /> : <Check size={17} />}<span>{feedback.message}</span></div>}
            <div className="work-card-footer"><File size={15} /> {currentSources.size} tệp nguồn <span aria-hidden="true">·</span> {pages.length} trang</div>
          </div>
        </section>

        <aside className="export-panel" aria-labelledby="export-title">
          <div className="export-heading">
            <span className="export-symbol"><Download size={20} /></span>
            <div><h2 id="export-title">Xuất PDF</h2><p>Tải kết quả về thiết bị</p></div>
          </div>
          <form onSubmit={exportPdf}>
            <fieldset disabled={Boolean(busy)}>
              <label className="field">Tên tệp
                <span className="filename-field"><input value={name} maxLength={124} onChange={(event) => setName(event.target.value)} /><span>.{format}</span></span>
              </label>
              <label className="field">Trang xuất
                <span className="select-field">
                  <select value={scope} onChange={(event) => setScope(event.target.value as Scope)}>
                    <option value="all">Tất cả các trang</option>
                    <option value="selected">Trang đã chọn ({selectedPages.length})</option>
                    <option value="ranges">Nhập khoảng trang</option>
                  </select>
                  <ChevronDown size={16} />
                </span>
              </label>
              {scope === 'ranges' && (
                <label className="field">{format === 'zip' ? 'Nhóm trang' : 'Khoảng trang'}
                  <textarea rows={format === 'zip' ? 3 : 2} value={ranges} placeholder={format === 'zip' ? '1–3; 4–6; 7, 9' : '1–3, 7, 10–12'} onChange={(event) => setRanges(event.target.value)} />
                  <small>{format === 'zip' ? 'Dùng dấu chấm phẩy hoặc xuống dòng để tách nhóm.' : 'Số trang tính theo thứ tự đang hiển thị.'}</small>
                </label>
              )}
              <label className="field">Định dạng
                <span className="select-field">
                  <select value={format} onChange={(event) => setFormat(event.target.value as 'pdf' | 'zip')}>
                    <option value="pdf">Một tệp PDF</option>
                    <option value="zip">{scope === 'ranges' ? 'ZIP · Mỗi nhóm một PDF' : 'ZIP · Mỗi trang một PDF'}</option>
                  </select>
                  <ChevronDown size={16} />
                </span>
              </label>
              {hasImages && <label className="field">Khổ trang ảnh
                <span className="select-field"><select value={paper} onChange={(event) => setPaper(event.target.value as PaperSize)}>
                  <option value="original">Theo kích thước ảnh</option><option value="a4">A4</option>
                </select><ChevronDown size={16} /></span>
              </label>}
            </fieldset>
            {hasInteractiveContent && <p className="export-notice">Tài liệu nguồn có form hoặc chữ ký số. Kiểm tra bản xuất vì những phần này có thể thay đổi.</p>}
            <button className="button primary download-button" type="submit" disabled={!canExport}><Download size={18} /> {format === 'zip' ? 'Tải ZIP' : 'Tải PDF'}</button>
            {busy && <p className="export-progress" role="status">{busy}</p>}
            {busy && activeJob.current?.kind === 'export' && (
              <button className="text-button cancel-export" type="button" onClick={() => {
                activeJob.current?.cancel?.();
                activeJob.current = null;
                setBusy('');
                setFeedback({ message: 'Đã hủy xuất tệp.' });
              }}>Hủy xuất tệp</button>
            )}
          </form>
          <div className="export-privacy"><LockKeyhole size={15} /> Tệp được xử lý ngay trong tab</div>
        </aside>
      </main>

      <footer className="site-footer"><span>FrondPDF</span><button type="button" className="text-button" onClick={() => setShowHelp(true)}>Cách sử dụng</button></footer>

      {showHelp && <Dialog title="Cách sử dụng" close={() => setShowHelp(false)}>
        <ol className="help-list">
          <li>Chọn hoặc kéo vào tệp PDF, JPG hay PNG.</li>
          <li>Kéo tay nắm hoặc dùng nút di chuyển trên từng trang. Bấm vào ảnh thu nhỏ để xem trước.</li>
          <li>Chọn các trang cần xuất và tải PDF hoặc ZIP về thiết bị.</li>
        </ol>
        <p>Tải lại, đóng tab hoặc bấm Xóa phiên sẽ xóa phiên làm việc. Tệp bạn đã tải xuống được lưu theo cài đặt của trình duyệt.</p>
        <p>Giới hạn mỗi phiên là 150 MB và 600 trang. Ứng dụng hỗ trợ ảnh đến 32 megapixel và PDF không mã hóa.</p>
      </Dialog>}

      {confirmClear && <Dialog title="Xóa phiên làm việc?" close={() => setConfirmClear(false)}>
        <p>Tệp đang mở và lịch sử thao tác trong tab sẽ bị xóa.</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={() => setConfirmClear(false)}>Quay lại</button>
          <button type="button" className="button danger" onClick={clearSession}><Trash2 size={17} /> Xóa phiên</button>
        </div>
      </Dialog>}

      {previewPage && <Dialog title={`Trang ${previewIndex + 1} / ${pages.length}`} close={() => setPreviewId(undefined)}>
        <PagePreview key={previewPage.id} page={previewPage} source={sources.get(previewPage.sourceId)!} renderer={preview.current!} large />
        <div className="dialog-actions preview-navigation">
          <button type="button" className="button secondary" disabled={previewIndex === 0} onClick={() => setPreviewId(pages[previewIndex - 1].id)}><ArrowUp size={16} /> Trang trước</button>
          <button type="button" className="button secondary" disabled={previewIndex === pages.length - 1} onClick={() => setPreviewId(pages[previewIndex + 1].id)}>Trang sau <ArrowDown size={16} /></button>
        </div>
      </Dialog>}
    </div>
  );
}
