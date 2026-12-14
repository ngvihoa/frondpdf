import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, useSensor, useSensors,
  type CollisionDetection, type DragStartEvent, type UniqueIdentifier,
} from '@dnd-kit/core';
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowLeft, ArrowRight, FileText, GripVertical, RotateCw, X } from 'lucide-react';
import { PagePreview } from './PagePreview';
import type { ImageLayoutOptions } from './image-layout';
import type { Copy } from './locale';
import type { PageRef, SourceFile } from './pages';
import type { PdfPreview } from './pdf-preview';

interface GridProps {
  pages: PageRef[];
  sources: ReadonlyMap<string, SourceFile>;
  selected: ReadonlySet<string>;
  disabled: boolean;
  text: Copy;
  renderer: PdfPreview;
  imageLayout: ImageLayoutOptions;
  onSelect: (id: string) => void;
  onPreview: (id: string) => void;
  onMove: (id: string, destination: number) => void;
  onRotate: (id: string) => void;
  onRemove: (id: string) => void;
}

interface CardProps {
  page: PageRef;
  index: number;
  source: SourceFile;
  selected: boolean;
  grid: GridProps;
}

function isInside(element: HTMLElement | null, { x, y }: { x: number; y: number }) {
  const bounds = element?.getBoundingClientRect();
  return Boolean(bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom);
}

function PageCard({ page, index, source, selected, grid }: CardProps) {
  const { disabled, text, pages, renderer, imageLayout, onSelect, onPreview, onMove, onRotate, onRemove } = grid;
  const dragDisabled = disabled || pages.length < 2;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id, disabled: dragDisabled,
  });

  return (
    <li ref={setNodeRef} className={`page-card${selected ? ' selected' : ''}${isDragging ? ' page-placeholder' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}>
      <div className="page-card-top">
        <label className="check-label">
          <input type="checkbox" aria-label={text.selectPage(index + 1)} checked={selected} disabled={disabled} onChange={() => onSelect(page.id)} />
          <span>{index + 1}</span>
        </label>
        <button type="button" className="drag-handle" ref={setActivatorNodeRef} {...attributes} {...listeners}
          disabled={dragDisabled} title={text.dragHandle} aria-label={text.dragPage(index + 1)}>
          <GripVertical size={17} aria-hidden="true" />
        </button>
      </div>
      <button type="button" className="thumbnail-button" aria-label={text.previewPage(index + 1)} onClick={() => onPreview(page.id)}>
        <PagePreview page={page} source={source} renderer={renderer} unavailableLabel={text.unavailablePreview}
          imageLayout={source.kind === 'pdf' ? undefined : imageLayout} />
      </button>
      <div className="page-caption" title={source.file.name}>{source.file.name}</div>
      <div className="page-actions">
        <button type="button" className="icon-button" title={text.moveEarlier} aria-label={text.movePageEarlier(index + 1)}
          disabled={index === 0 || disabled} onClick={() => onMove(page.id, index - 1)}><ArrowLeft size={15} /></button>
        <button type="button" className="icon-button" title={text.moveLater} aria-label={text.movePageLater(index + 1)}
          disabled={index === pages.length - 1 || disabled} onClick={() => onMove(page.id, index + 1)}><ArrowRight size={15} /></button>
        <button type="button" className="icon-button" title={text.rotateDegrees} aria-label={text.rotatePage(index + 1)}
          disabled={disabled} onClick={() => onRotate(page.id)}><RotateCw size={15} /></button>
        <button type="button" className="icon-button" title={text.remove} aria-label={text.removePage(index + 1)}
          disabled={disabled} onClick={() => onRemove(page.id)}><X size={16} /></button>
      </div>
    </li>
  );
}

export function PageGrid(props: GridProps) {
  const { pages, sources, selected, text, onMove } = props;
  const list = useRef<HTMLOListElement>(null);
  const pointerDrag = useRef<{ id: number; releasedOutside: boolean } | undefined>(undefined);
  const [dragging, setDragging] = useState<{ id: string; image?: string }>();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: reducedMotion ? 'auto' : 'smooth' }),
  );
  const ids = pages.map((page) => page.id);
  const indexOf = (id: UniqueIdentifier) => ids.indexOf(String(id));
  const draggingIndex = dragging ? indexOf(dragging.id) : -1;
  const draggedPage = pages[draggingIndex];
  const draggedSource = draggedPage ? sources.get(draggedPage.sourceId) : undefined;

  const detectCollision: CollisionDetection = (args) => {
    const pointer = args.pointerCoordinates;
    if (pointer) {
      if (!isInside(list.current, pointer)) return [];
      const hovered = pointerWithin(args);
      if (hovered.length) return hovered;
    }
    return closestCenter(args);
  };

  useEffect(() => {
    // The final pointer event can precede dnd kit's next collision update.
    function checkRelease(event: PointerEvent) {
      const drag = pointerDrag.current;
      if (drag?.id === event.pointerId) drag.releasedOutside = !isInside(list.current, event);
    }
    window.addEventListener('pointerup', checkRelease, true);
    return () => window.removeEventListener('pointerup', checkRelease, true);
  }, []);

  function startDrag({ active, activatorEvent }: DragStartEvent) {
    const card = list.current?.children.item(indexOf(active.id));
    const canvas = card?.querySelector<HTMLCanvasElement>('canvas:not([hidden])');
    pointerDrag.current = activatorEvent instanceof PointerEvent
      ? { id: activatorEvent.pointerId, releasedOutside: false } : undefined;
    setDragging({ id: String(active.id), image: canvas?.toDataURL() });
  }

  function clearDrag() {
    pointerDrag.current = undefined;
    setDragging(undefined);
  }

  return (
    <DndContext sensors={sensors} collisionDetection={detectCollision}
      cancelDrop={() => pointerDrag.current?.releasedOutside ?? false}
      accessibility={{
        screenReaderInstructions: { draggable: text.dragInstructions },
        announcements: {
          onDragStart: ({ active }) => text.dragPickedUp(indexOf(active.id) + 1),
          onDragOver: ({ over }) => over ? text.dragPosition(indexOf(over.id) + 1, pages.length) : undefined,
          onDragEnd: ({ over }) => over ? text.dragDropped(indexOf(over.id) + 1) : text.dragCanceled,
          onDragCancel: () => text.dragCanceled,
        },
      }}
      onDragStart={startDrag} onDragCancel={clearDrag}
      onDragEnd={({ active, over }) => {
        clearDrag();
        if (over) onMove(String(active.id), indexOf(over.id));
      }}>
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <ol ref={list} className="page-grid">
          {pages.map((page, index) => (
            <PageCard key={page.id} page={page} index={index} source={sources.get(page.sourceId)!}
              selected={selected.has(page.id)} grid={props} />
          ))}
        </ol>
      </SortableContext>
      {createPortal(
        <DragOverlay dropAnimation={reducedMotion ? null : undefined} style={{ pointerEvents: 'none' }}>
          {draggedSource && dragging && (
            <div className={`page-drag-overlay${selected.has(dragging.id) ? ' selected' : ''}`} aria-hidden="true">
              <div className="page-card-top">
                <span className="check-label">{draggingIndex + 1}</span>
                <GripVertical size={17} />
              </div>
              <div className="preview-surface">
                {dragging.image ? <img src={dragging.image} alt="" /> : <FileText className="preview-placeholder" size={28} />}
              </div>
              <div className="page-caption">{draggedSource.file.name}</div>
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
