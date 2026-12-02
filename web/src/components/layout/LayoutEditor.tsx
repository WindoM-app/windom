import { useCallback, useEffect, useRef, useState } from 'react';
import { ReactGridLayout, noCompactor, type Compactor, type Layout, type LayoutItem } from 'react-grid-layout';
import { absoluteStrategy } from 'react-grid-layout/core';
import { AlignCenter, AlignLeft, AlignRight, Info } from 'lucide-react';
import {
  GRID_GAP,
  GRID_PADDING,
  WIDGETS,
  alignFor,
  describePlace,
  layoutFor,
  moveWidget,
  resetPatch,
  resizeWidget,
  defaultLayout,
  isOptional,
  placeWidget,
  snapToCentre,
  OPTIONAL_WIDGET_IDS,
  type Align,
  type GridItem,
  type GridShape,
  type WidgetId,
} from '../../lib/dashboard-grid';
import { HIDDEN_NOTE, canRemove, type HiddenReason } from '../../lib/widget-visibility';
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
  /** The window's height: edit mode draws the grid shorter by the toolbar's strip. */
  height: number;
  onSave: (drawn: GridItem[]) => void;
  onDone: () => void;
  /** Widgets off the grid for now, and why. */
  hidden: Map<WidgetId, HiddenReason>;
  hide: (id: WidgetId) => void;
  show: (id: WidgetId, reason: HiddenReason) => boolean;
  remembered: (id: WidgetId) => GridItem | undefined;
}

const ALIGN_CONTROLS: { a: Align; label: string; Icon: typeof AlignLeft }[] = [
  { a: 'start', label: 'Content to the start', Icon: AlignLeft },
  { a: 'center', label: 'Content centred', Icon: AlignCenter },
  { a: 'end', label: 'Content to the end', Icon: AlignRight },
];

/** Within this many cells of the middle, a drag shows the centre line as reached. */
const NEAR = 1;

/** Height kept free under the grid for the toolbar (globals.css --edit-strip). */
const EDIT_STRIP = 56;

/**
 * Edit mode for the dashboard grid (#591): drag a widget to move it, drop it
 * on another to swap them, drag its corner to resize, or use the keyboard
 * (arrows move, Shift+arrows resize). Undo, reset and Done in the toolbar.
 */
export function LayoutEditor({ shape, layout, width, height, onSave, onDone, hidden, hide, show, remembered }: Props) {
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
    if (pending.current) onSave(pending.current);
    pending.current = null;
  }, [onSave]);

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
    setDrag(null);
    if (to.x === oldItem.x && to.y === oldItem.y) return;
    // Dropped near the middle: exactly on it, if any snapped place is allowed.
    for (const option of snapToCentre(id, to, cols, rows)) {
      const snapped = moveWidget(draft, id, option.place, cols, rows);
      if (!snapped) continue;
      const next = option.centred ? withAlign(snapped, id, 'center') : snapped;
      return commit(next, `${describePlace(next.find((g) => g.i === id)!)}. Centred`);
    }
    const next = moveWidget(draft, id, to, cols, rows);
    commit(next, next ? describePlace(next.find((g) => g.i === id)!) : `${WIDGETS[id].label} cannot go there`);
  };

  // Where the dragged tile is against the middle lines.
  const [drag, setDrag] = useState<{ x: 'near' | 'on' | null; y: 'near' | 'on' | null } | null>(null);
  const onDrag = (_: Layout, __: LayoutItem | null, item: LayoutItem | null) => {
    if (!item) return;
    const near = (start: number, size: number, total: number): 'near' | 'on' | null => {
      const off = Math.abs(start + size / 2 - total / 2);
      return off === 0 ? 'on' : off <= NEAR ? 'near' : null;
    };
    const next = { x: near(item.x, item.w, cols), y: near(item.y, item.h, rows) };
    setDrag((d) => (d && d.x === next.x && d.y === next.y ? d : next));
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

  const onGrid = (id: WidgetId) => draft.some((g) => g.i === id);
  // Sidebar sections and search that could go on the grid, and widgets off it for now.
  const addable = OPTIONAL_WIDGET_IDS.filter((id) => !onGrid(id) && !hidden.has(id));
  const waiting = [...hidden].filter(([id]) => !onGrid(id));

  const add = (id: WidgetId) => {
    setTrayOpen(false);
    const reason = hidden.get(id);
    // Not just a switch (set up finance, connect an account, pick music):
    // leave edit mode so what opens can be seen.
    if (reason && !show(id, reason)) return finish();
    const next = placeWidget(draft, id, shape, remembered(id));
    if (next) setFocusId(id);
    commit(
      next,
      next
        ? `${describePlace(next.find((g) => g.i === id)!)}. Added`
        : `No room for ${WIDGETS[id].label}: make some space first`,
    );
  };

  const remove = (id: WidgetId) => {
    if (!canRemove(id)) return;
    if (!isOptional(id)) hide(id);
    const where = isOptional(id) && id !== 'search' ? ', back in the sidebar' : '. Add a widget brings it back';
    commit(
      draft.filter((g) => g.i !== id),
      `${WIDGETS[id].label} removed${where}`,
    );
    doneRef.current?.focus();
  };

  const setAlign = (id: WidgetId, a: Align) =>
    commit(withAlign(draft, id, a), `${WIDGETS[id].label}: content ${a === 'center' ? 'centred' : `to the ${a}`}`);

  /** The keyboard's way to the middle: C centres a widget across the page. */
  const centre = (id: WidgetId) => {
    const g = draft.find((d) => d.i === id)!;
    const mid = { ...g, x: Math.floor((cols - g.w) / 2) };
    for (const option of snapToCentre(id, mid, cols, rows).filter((o) => o.centred && !o.middle)) {
      const next = moveWidget(draft, id, option.place, cols, rows);
      // Into free cells only: a key press should not push a neighbour away.
      const others = (l: GridItem[]) => JSON.stringify(l.filter((d) => d.i !== id));
      if (next && others(next) === others(draft))
        return commit(withAlign(next, id, 'center'), `${describePlace(next.find((d) => d.i === id)!)}. Centred`);
    }
    commit(null, `${WIDGETS[id].label} cannot be centred there`);
  };

  const onTileKey = (id: WidgetId) => (event: React.KeyboardEvent) => {
    if ((event.key === 'Delete' || event.key === 'Backspace') && canRemove(id)) {
      event.preventDefault();
      remove(id);
      return;
    }
    if (event.key === 'c' || event.key === 'C') {
      event.preventDefault();
      centre(id);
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
    commit(
      layoutFor({ ...defaultLayout, ...patch }, shape, new Set<string>(hidden.keys())),
      'Widgets back in their default places',
    );
  };

  const flip = refusals % 2 === 1;
  const gridLayout = draft.map((g) => ({ ...g, minW: WIDGETS[g.i].minW, minH: WIDGETS[g.i].minH, moved: flip }));

  return (
    <>
      {drag && (
        <>
          <div className="grid-guide grid-guide-v" data-state={drag.x ?? 'far'} aria-hidden="true" />
          <div className="grid-guide grid-guide-h" data-state={drag.y ?? 'far'} aria-hidden="true" />
        </>
      )}
      <div className="grid-edit-toolbar glass-panel glass-panel--dark" role="toolbar" aria-label="Arrange widgets">
        <details className="grid-edit-help">
          <summary aria-label="How to arrange widgets" title="How to arrange widgets">
            <Info size={16} aria-hidden="true" />
          </summary>
          <p className="grid-edit-help-text glass-panel glass-panel--dark">
            Drag to move; near the middle a widget snaps to the centre. Drop on a widget to swap, drag a corner to
            resize. Keys: arrows move, Shift+arrows resize, C centres, Delete removes.
          </p>
        </details>
        <div className="grid-edit-add">
          <button
            type="button"
            className="grid-edit-btn"
            aria-expanded={trayOpen}
            aria-controls="grid-edit-tray"
            disabled={addable.length === 0 && waiting.length === 0}
            onClick={() => setTrayOpen((o) => !o)}
          >
            Add a widget
          </button>
          {trayOpen && (
            <div id="grid-edit-tray" className="grid-edit-tray glass-panel glass-panel--dark">
              {addable.length > 0 && (
                <ul aria-label="Widgets to add">
                  {addable.map((id) => (
                    <li key={id}>
                      <button type="button" className="grid-edit-tray-item" onClick={() => add(id)}>
                        <span>{WIDGETS[id].label}</span>
                        <span className="grid-edit-tray-note">{id === 'search' ? 'New' : 'In the sidebar now'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {waiting.length > 0 && (
                <>
                  <h2 className="grid-edit-tray-heading" id="grid-edit-hidden">
                    Hidden
                  </h2>
                  <ul aria-labelledby="grid-edit-hidden">
                    {waiting.map(([id, reason]) => (
                      <li key={id}>
                        <button type="button" className="grid-edit-tray-item" onClick={() => add(id)}>
                          <span>{WIDGETS[id].label}</span>
                          <span className="grid-edit-tray-note">{HIDDEN_NOTE[reason]}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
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
          // The same rows in less height, so the toolbar below covers nothing.
          rowHeight: Math.max(1, (height - EDIT_STRIP - 2 * GRID_PADDING - (rows - 1) * GRID_GAP) / rows),
          margin: [GRID_GAP, GRID_GAP],
          containerPadding: [GRID_PADDING, GRID_PADDING],
          maxRows: rows,
        }}
        dragConfig={{ enabled: true, bounded: true, cancel: '.grid-edit-remove, .grid-edit-align' }}
        resizeConfig={{ enabled: true, handles: ['se'] }}
        compactor={overlapWhileDragging}
        positionStrategy={absoluteStrategy}
        autoSize={false}
        className="grid-edit-surface"
        onDrag={onDrag}
        onDragStop={onDragStop}
        onResizeStop={onResizeStop}
      >
        {draft.map((g) => (
          <div
            key={g.i}
            className={`grid-tile grid-tile-${g.i} grid-edit-tile`}
            data-align={alignFor(g)}
            tabIndex={0}
            aria-label={`${describePlace(g)}. Arrows move, Shift and arrows resize, C centres${canRemove(g.i) ? ', Delete removes' : ''}.`}
            onKeyDown={onTileKey(g.i)}
          >
            <span className="grid-edit-label" aria-hidden="true">
              {WIDGETS[g.i].label}
            </span>
            <span className="grid-edit-align" role="group" aria-label={`${WIDGETS[g.i].label} content`}>
              {ALIGN_CONTROLS.map(({ a, label, Icon }) => (
                <button
                  key={a}
                  type="button"
                  tabIndex={-1}
                  aria-label={label}
                  title={label}
                  aria-pressed={alignFor(g) === a}
                  onClick={() => setAlign(g.i, a)}
                >
                  <Icon size={12} aria-hidden="true" />
                </button>
              ))}
            </span>
            {canRemove(g.i) && (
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

function withAlign(layout: GridItem[], id: WidgetId, a: Align): GridItem[] {
  return layout.map((g) => (g.i === id ? { ...g, a } : g));
}
