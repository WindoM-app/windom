import { useCallback, useEffect, useRef, useState } from 'react';
import { ReactGridLayout, noCompactor, type Compactor, type Layout, type LayoutItem } from 'react-grid-layout';
import { absoluteStrategy } from 'react-grid-layout/core';
import {
  GRID_GAP,
  GRID_PADDING,
  WIDGETS,
  describePlace,
  layoutFor,
  layoutPatch,
  moveWidget,
  resetPatch,
  resizeWidget,
  defaultLayout,
  isOptional,
  pinWidget,
  OPTIONAL_WIDGET_IDS,
  type OptionalWidgetId,
  type GridItem,
  type GridShape,
  type LayoutSettings,
  type WidgetId,
} from '../../lib/dashboard-grid';
import { remeasureGlass } from '../../hooks/useLiquidGlass';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WIDGET_CONTENT } from './widget-content';

// Widgets may pass over each other while dragged; on drop moveWidget either
// swaps with the one widget underneath or refuses, so nothing ends up stacked.
const overlapWhileDragging: Compactor = { ...noCompactor, allowOverlap: true };

const SAVE_DELAY_MS = 800;

interface Props {
  shape: GridShape;
  layout: GridItem[];
  width: number;
  onSave: (patch: Partial<LayoutSettings>) => void;
  onDone: () => void;
}

/**
 * Edit mode for the dashboard grid (#591): drag a widget to move it, drop it
 * on another to swap them, drag its corner to resize, or use the keyboard
 * (arrows move, Shift+arrows resize). Undo, reset and Done in the toolbar.
 */
export function LayoutEditor({ shape, layout, width, onSave, onDone }: Props) {
  const { cols, rows } = shape;
  const [draft, setDraft] = useState(layout);
  const [history, setHistory] = useState<GridItem[][]>([]);
  // react-grid-layout ignores a layout prop equal to the last one, so a refused
  // drop flips every item's `moved` flag to make it take the draft back.
  const [refusals, setRefusals] = useState(0);
  const [message, setMessage] = useState('');
  const doneRef = useRef<HTMLButtonElement>(null);
  const pending = useRef<GridItem[] | null>(null);

  const flush = useCallback(() => {
    if (pending.current) onSave(layoutPatch(pending.current, shape));
    pending.current = null;
  }, [onSave, shape]);

  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, flush]);
  useEffect(() => flush, [flush]);
  useEffect(() => remeasureGlass(), [draft]);
  useEffect(() => doneRef.current?.focus(), []);

  const commit = useCallback(
    (next: GridItem[] | null, said: string) => {
      if (!next) {
        setRefusals((n) => n + 1);
        setMessage(said);
        return;
      }
      setHistory((h) => [...h.slice(-49), draft]);
      setDraft(next);
      pending.current = next;
      setMessage(said);
    },
    [draft],
  );

  const finish = useCallback(() => {
    flush();
    onDone();
  }, [flush, onDone]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [finish]);

  const place = (item: LayoutItem | null) => item && { x: item.x, y: item.y, w: item.w, h: item.h };

  const onDragStop = (_: Layout, oldItem: LayoutItem | null, newItem: LayoutItem | null) => {
    const to = place(newItem);
    if (!oldItem || !to) return;
    const id = oldItem.i as WidgetId;
    if (to.x === oldItem.x && to.y === oldItem.y) return;
    const next = moveWidget(draft, id, to, cols, rows);
    commit(next, next ? describePlace(next.find((g) => g.i === id)!) : `${WIDGETS[id].label} cannot go there`);
  };

  const onResizeStop = (_: Layout, oldItem: LayoutItem | null, newItem: LayoutItem | null) => {
    const to = place(newItem);
    if (!oldItem || !to) return;
    const id = oldItem.i as WidgetId;
    const current = draft.find((g) => g.i === id)!;
    // A resize from the corner keeps the top-left cell.
    const next =
      to.x === current.x && to.y === current.y ? resizeWidget(draft, id, { w: to.w, h: to.h }, cols, rows) : null;
    commit(
      next,
      next ? describePlace(next.find((g) => g.i === id)!) : `${WIDGETS[id].label} cannot be that size there`,
    );
  };

  const [trayOpen, setTrayOpen] = useState(false);
  const [focusId, setFocusId] = useState<WidgetId | null>(null);
  // react-grid-layout draws a new tile one render after the layout gains it.
  useEffect(() => {
    if (!focusId) return;
    const timer = setTimeout(() => {
      document.querySelector<HTMLElement>(`.grid-edit-tile.grid-tile-${focusId}`)?.focus();
      setFocusId(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [focusId]);

  const addable = OPTIONAL_WIDGET_IDS.filter((id) => !draft.some((g) => g.i === id));

  const add = (id: OptionalWidgetId) => {
    const next = pinWidget(draft, id, shape);
    setTrayOpen(false);
    if (next) setFocusId(id);
    commit(
      next,
      next
        ? `${describePlace(next.find((g) => g.i === id)!)}. Added`
        : `No room for ${WIDGETS[id].label}: make some space first`,
    );
  };

  const remove = (id: WidgetId) => {
    if (!isOptional(id)) return;
    commit(
      draft.filter((g) => g.i !== id),
      `${WIDGETS[id].label} removed${id === 'search' ? '' : ', back in the sidebar'}`,
    );
    doneRef.current?.focus();
  };

  const onTileKey = (id: WidgetId) => (event: React.KeyboardEvent) => {
    if ((event.key === 'Delete' || event.key === 'Backspace') && isOptional(id)) {
      event.preventDefault();
      remove(id);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const g = draft.find((d) => d.i === id)!;
    const [dx, dy] = step;
    const next = event.shiftKey
      ? resizeWidget(draft, id, { w: g.w + dx, h: g.h + dy }, cols, rows)
      : moveWidget(draft, id, { x: g.x + dx, y: g.y + dy, w: g.w, h: g.h }, cols, rows);
    commit(next, next ? describePlace(next.find((d) => d.i === id)!) : `${WIDGETS[id].label} cannot go further`);
  };

  const undo = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((h) => h.slice(0, -1));
    setDraft(previous);
    pending.current = previous;
    setMessage('Undone');
  };

  const reset = () => {
    const patch = resetPatch(shape);
    commit(layoutFor({ ...defaultLayout, ...patch }, shape), 'Widgets back in their default places');
  };

  const flip = refusals % 2 === 1;
  const gridLayout = draft.map((g) => ({ ...g, minW: WIDGETS[g.i].minW, minH: WIDGETS[g.i].minH, moved: flip }));

  return (
    <>
      <div className="grid-edit-toolbar glass-panel" role="toolbar" aria-label="Arrange widgets">
        <span className="grid-edit-hint">
          Drag to move, drop on a widget to swap, drag a corner to resize. Arrows move, Shift+arrows resize.
        </span>
        <div className="grid-edit-add">
          <button
            type="button"
            className="grid-edit-btn"
            aria-expanded={trayOpen}
            aria-controls="grid-edit-tray"
            disabled={addable.length === 0}
            onClick={() => setTrayOpen((o) => !o)}
          >
            Add a widget
          </button>
          {trayOpen && (
            <ul id="grid-edit-tray" className="grid-edit-tray glass-panel" aria-label="Widgets to add">
              {addable.map((id) => (
                <li key={id}>
                  <button type="button" className="grid-edit-tray-item" onClick={() => add(id)}>
                    {WIDGETS[id].label}
                    {id !== 'search' && <span className="grid-edit-tray-note">from the sidebar</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="button" className="grid-edit-btn" onClick={undo} disabled={history.length === 0}>
          Undo
        </button>
        <button type="button" className="grid-edit-btn" onClick={reset}>
          Reset
        </button>
        <button type="button" className="grid-edit-btn grid-edit-done" ref={doneRef} onClick={finish}>
          Done
        </button>
      </div>
      <p className="sr-only" role="status">
        {message}
      </p>
      <ReactGridLayout
        width={width}
        layout={gridLayout}
        gridConfig={{
          cols,
          rowHeight: shape.rowHeight,
          margin: [GRID_GAP, GRID_GAP],
          containerPadding: [GRID_PADDING, GRID_PADDING],
          maxRows: rows,
        }}
        dragConfig={{ enabled: true, bounded: true, cancel: '.grid-edit-remove' }}
        resizeConfig={{ enabled: true, handles: ['se'] }}
        compactor={overlapWhileDragging}
        positionStrategy={absoluteStrategy}
        autoSize={false}
        className="grid-edit-surface"
        onDragStop={onDragStop}
        onResizeStop={onResizeStop}
      >
        {draft.map((g) => (
          <div
            key={g.i}
            className={`grid-tile grid-tile-${g.i} grid-edit-tile`}
            data-align={WIDGETS[g.i].align}
            tabIndex={0}
            aria-label={`${describePlace(g)}. Arrows move, Shift and arrows resize${isOptional(g.i) ? ', Delete removes' : ''}.`}
            onKeyDown={onTileKey(g.i)}
          >
            <span className="grid-edit-label" aria-hidden="true">
              {WIDGETS[g.i].label}
            </span>
            {isOptional(g.i) && (
              <button
                type="button"
                className="grid-edit-remove"
                tabIndex={-1}
                aria-label={`Remove ${WIDGETS[g.i].label}`}
                onClick={() => remove(g.i)}
              >
                ×
              </button>
            )}
            <div className="grid-edit-content" inert>
              <ErrorBoundary name={WIDGETS[g.i].label} silent>
                {WIDGET_CONTENT[g.i]()}
              </ErrorBoundary>
            </div>
          </div>
        ))}
      </ReactGridLayout>
    </>
  );
}
