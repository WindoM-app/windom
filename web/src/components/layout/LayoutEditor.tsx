import { useCallback, useEffect, useRef, useState } from 'react';
import { ReactGridLayout, noCompactor, type Compactor, type Layout, type LayoutItem } from 'react-grid-layout';
import { absoluteStrategy } from 'react-grid-layout/core';
import { Info, LockOpen, Undo2 } from 'lucide-react';
import {
  GRID_GAP,
  GRID_PADDING,
  WIDGETS,
  alignFor,
  describePlace,
  layoutFor,
  moveWidget,
  withAppearance,
  putBackInGrid,
  resetPatch,
  removeWidget,
  resizeWidget,
  defaultLayout,
  isOptional,
  placeWidget,
  snapToCentre,
  OPTIONAL_WIDGET_IDS,
  type GridItem,
  type GridShape,
  type WidgetId,
} from '../../lib/dashboard-grid';
import { canRemove, isFlagged, type HiddenReason } from '../../lib/widget-visibility';
import { useLayoutDraft } from '../../hooks/useLayoutDraft';
import { AddWidgetTray } from './AddWidgetTray';
import { TileControls } from './TileControls';
import { tileProps } from '../../lib/grid-engine/tile';
import { radiusOf } from '../../lib/grid-engine/appearance';
import { withDirection, withPosition, type Position } from '../../lib/grid-engine/align';
import { positionName } from '../ui/PositionPicker';
import { withLayer } from '../../lib/grid-engine/layers';
import { modeRect, withModes, type SizeMode } from '../../lib/grid-engine/modes';
import {
  groupItems,
  isLocked,
  membersOf,
  moveGroup,
  resizeGroup,
  setLock,
  ungroup,
} from '../../lib/grid-engine/groups';
import { groupHulls, lockedNotice, selectionActions } from '../../lib/grid-engine/edit-ui';
import { GroupButtons } from '../ui/GroupButtons';
import { LockToggle } from '../ui/LockToggle';
import { ResetButton } from '../ui/ResetButton';
import { AppearanceEditor } from './AppearanceEditor';
import { remeasureGlass } from '../../hooks/useLiquidGlass';
import { useEditTileGlass } from '../../hooks/useTileGlass';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { WIDGET_CONTENT } from './widget-content';

const CENTRE: Position = { h: 'center', v: 'center' };

// Widgets may pass over each other while dragged; on drop moveWidget lets a
// floating (ov) tile stay over others and otherwise either swaps with the one
// widget underneath or refuses, so nothing but a floating tile ends up stacked.
const overlapWhileDragging: Compactor = { ...noCompactor, allowOverlap: true };

interface Props {
  shape: GridShape;
  layout: GridItem[];
  width: number;
  /** The window's height: edit mode draws the grid shorter by the toolbar's strip. */
  height: number;
  onSave: (drawn: GridItem[]) => string | void;
  /** Reset also brings back core widgets that were taken off and clears the template badge. */
  onResetShared?: () => () => void;
  onDone: () => void;
  /** Widgets off the grid for now, and why. */
  hidden: Map<WidgetId, HiddenReason>;
  hide: (id: WidgetId) => void;
  show: (id: WidgetId, reason: HiddenReason) => boolean;
  remembered: (id: WidgetId) => GridItem | undefined;
}

/** Within this many cells of the middle, a drag shows the centre line as reached. */
const NEAR = 1;

type Nearness = 'near' | 'on' | null;

/** How close a span (`start`, `size`) is to the middle of `total` cells. */
function nearMiddle(start: number, size: number, total: number): Nearness {
  const off = Math.abs(start + size / 2 - total / 2);
  if (off === 0) return 'on';
  return off <= NEAR ? 'near' : null;
}

/** Height kept free under the grid for the toolbar (globals.css --edit-strip). */
const EDIT_STRIP = 56;
/** How far a group's hull stands outside its members. */
const HULL_PAD = 6;

/**
 * Edit mode for the dashboard grid (#591): drag a widget to move it, drop it
 * on another to swap them, drag its corner to resize, or use the keyboard
 * (arrows move, Shift+arrows resize). Undo, reset and Done in the toolbar.
 */
export function LayoutEditor(props: Props) {
  // The draft is in one grid's cells: a window that changes shape (narrow, short) starts a fresh editor, which stores the old one's pending edit on the way out.
  return <ArrangeEditor key={`${props.shape.cols}x${props.shape.rows}`} {...props} />;
}

function ArrangeEditor({
  shape,
  layout,
  width,
  height,
  onSave,
  onResetShared,
  onDone,
  hidden,
  hide,
  show,
  remembered,
}: Props) {
  const { cols, rows } = shape;
  const { draft, message, refused, commit, undo, flush, canUndo, flip } = useLayoutDraft(layout, onSave);
  const doneRef = useRef<HTMLButtonElement>(null);
  // Undo runs later than the step it undoes, so it must call the widget switches as they are by then, not as they were.
  const switches = useRef({ show, hide });
  useEffect(() => {
    switches.current = { show, hide };
  });

  // A refused move of a locked tile: the tile shakes (an outline flash under reduced motion) and a toast offers Unlock.
  const [shake, setShake] = useState<WidgetId | null>(null);
  const [toast, setToast] = useState<{ id: WidgetId; text: string } | null>(null);
  const shakeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refuseLocked = (id: WidgetId, said = `${lockedNotice(WIDGETS[id].label)}: unlock it first`) => {
    commit(null, said);
    setShake(id);
    setToast({ id, text: lockedNotice(WIDGETS[id].label) });
    clearTimeout(shakeTimer.current);
    shakeTimer.current = setTimeout(() => {
      setShake(null);
      setToast(null);
    }, 4000);
  };
  useEffect(() => () => clearTimeout(shakeTimer.current), []);
  const press = useRef<{ id: WidgetId; x: number; y: number } | null>(null);

  useEditTileGlass(
    draft.map((g) => {
      const p = tileProps(g, draft, alignFor(g)) as unknown as {
        'data-surface'?: string;
        style: Record<string, unknown>;
      };
      return { id: g.i, surface: p['data-surface'], rr: String(p.style['--ap-rr'] ?? '') };
    }),
  );
  useEffect(() => remeasureGlass(), [draft]);
  useEffect(() => doneRef.current?.focus(), []);

  const finish = useCallback(() => {
    flush();
    onDone();
  }, [flush, onDone]);

  // The selection (#648): tiles clicked, whole groups at a time. Stale ids (removed, undone away) are ignored.
  const [picked, setPicked] = useState<ReadonlySet<WidgetId>>(new Set());
  const chosen = draft.filter((g) => picked.has(g.i));
  const chosenIds = chosen.map((g) => g.i);
  const clearPicked = useCallback(() => setPicked(new Set()), []);
  const hasPicked = picked.size > 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape clears a selection first; with none, it leaves edit mode.
      if (hasPicked) clearPicked();
      else finish();
    };
    // A click on empty ground clears the selection; tiles, the toolbar and dialogs keep it.
    const onClick = (event: MouseEvent) => {
      if (!(event.target as Element | null)?.closest?.('.grid-edit-tile, .grid-edit-toolbar, [role="dialog"]'))
        clearPicked();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [finish, hasPicked, clearPicked]);

  /** Click selects the tile and its whole group; Shift-click adds to (or takes from) the selection. */
  const select = (id: WidgetId, additive: boolean) => {
    const ids = membersOf(draft, id).map((g) => g.i);
    setPicked((now) => {
      if (!additive) return new Set(ids);
      const next = new Set(now);
      const all = ids.every((i) => now.has(i));
      for (const i of ids) {
        if (all) next.delete(i);
        else next.add(i);
      }
      return next;
    });
  };

  const place = (item: LayoutItem | null) => item && { x: item.x, y: item.y, w: item.w, h: item.h };

  const onDragStop = (_: Layout, oldItem: LayoutItem | null, newItem: LayoutItem | null) => {
    const to = place(newItem);
    if (!oldItem || !to) return;
    const id = oldItem.i as WidgetId;
    setDrag(null);
    if (to.x === oldItem.x && to.y === oldItem.y) return;
    // One tile of a group dragged: the whole group moves by the same cells, as one undo step.
    if (membersOf(draft, id).length > 1) {
      const moved = moveGroup(draft, id, { dx: to.x - oldItem.x, dy: to.y - oldItem.y }, cols, rows);
      return commit(moved, moved ? `Group moved with ${WIDGETS[id].label}` : 'The group cannot go there');
    }
    const locked = isLocked(draft.find((g) => g.i === id)!);
    // Dropped near the middle: exactly on it, if any snapped place is allowed.
    for (const option of snapToCentre(id, to, cols, rows, locked)) {
      const snapped = moveWidget(draft, id, option.place, cols, rows);
      if (!snapped) continue;
      const next = option.centred
        ? withPosition(snapped, id, { h: 'center', ...(option.middle ? { v: 'center' as const } : {}) })
        : snapped;
      return commit(next, `${describePlace(next.find((g) => g.i === id)!)}. Centred`);
    }
    const next = moveWidget(draft, id, to, cols, rows);
    commit(next, next ? describePlace(next.find((g) => g.i === id)!) : `${WIDGETS[id].label} cannot go there`);
  };

  // Where the dragged tile is against the middle lines.
  const [drag, setDrag] = useState<{ x: Nearness; y: Nearness } | null>(null);
  const onDrag = (_: Layout, __: LayoutItem | null, item: LayoutItem | null) => {
    if (!item) return;
    const next = { x: nearMiddle(item.x, item.w, cols), y: nearMiddle(item.y, item.h, rows) };
    setDrag((d) => (d?.x === next.x && d.y === next.y ? d : next));
  };

  const onResizeStop = (_: Layout, oldItem: LayoutItem | null, newItem: LayoutItem | null) => {
    const to = place(newItem);
    if (!oldItem || !to) return;
    const id = oldItem.i as WidgetId;
    const current = draft.find((g) => g.i === id)!;
    const resize = membersOf(draft, id).length > 1 ? resizeGroup : resizeWidget;
    // A resize from the corner keeps the top-left cell.
    const next = to.x === current.x && to.y === current.y ? resize(draft, id, { w: to.w, h: to.h }, cols, rows) : null;
    commit(
      next,
      next ? describePlace(next.find((g) => g.i === id)!) : `${WIDGETS[id].label} cannot be that size there`,
    );
  };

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
      // The switch that put it back on goes back off with the step.
      reason === 'off' ? () => switches.current.hide(id) : undefined,
    );
  };

  const remove = (id: WidgetId) => {
    if (!canRemove(id)) return;
    const next = removeWidget(draft, id);
    if (!next) return refuseLocked(id, `${lockedNotice(WIDGETS[id].label)}: unlock it to remove it`);
    if (!isOptional(id)) hide(id);
    const where = isOptional(id) && id !== 'search' ? ', back in the sidebar' : '. Add a widget brings it back';
    commit(
      next,
      `${WIDGETS[id].label} removed${where}`,
      isOptional(id) ? undefined : () => void switches.current.show(id, 'off'),
    );
    doneRef.current?.focus();
  };

  // The tile whose appearance is being edited, and the button it hangs from.
  const [styling, setStyling] = useState<{ id: WidgetId; anchor: HTMLElement } | null>(null);
  const closeStyling = useCallback(() => setStyling(null), []);
  // The size mode being edited, outlined on the grid.
  const [preview, setPreview] = useState<SizeMode | null>(null);
  const styled = styling && draft.find((g) => g.i === styling.id);

  const setPosition = (id: WidgetId, p: Position) =>
    commit(withPosition(draft, id, p), `${WIDGETS[id].label}: ${positionName(p).toLowerCase()}`);
  const setDirection = (id: WidgetId, d: 'row' | 'col') =>
    commit(withDirection(draft, id, d), `${WIDGETS[id].label}: content in a ${d === 'row' ? 'row' : 'column'}`);

  /** The keyboard's way to the middle: C centres a widget across the page. */
  const centre = (id: WidgetId) => {
    const g = draft.find((d) => d.i === id)!;
    const mid = { ...g, x: Math.floor((cols - g.w) / 2) };
    for (const option of snapToCentre(id, mid, cols, rows, isLocked(g)).filter((o) => o.centred && !o.middle)) {
      const next = moveWidget(draft, id, option.place, cols, rows);
      // Into free cells only: a key press should not push a neighbour away.
      const others = (l: GridItem[]) => JSON.stringify(l.filter((d) => d.i !== id));
      if (next && others(next) === others(draft))
        return commit(withPosition(next, id, CENTRE), `${describePlace(next.find((d) => d.i === id)!)}. Centred`);
    }
    commit(null, `${WIDGETS[id].label} cannot be centred there`);
  };

  /** Lock the tiles (and their groups), or unlock them when every one is already locked. */
  const toggleLock = (ids: readonly WidgetId[]) => {
    const all = [...new Set(ids.flatMap((id) => membersOf(draft, id).map((g) => g.i)))];
    if (all.length === 0) return;
    const lock = !all.every((id) => isLocked(draft.find((g) => g.i === id)!));
    commit(
      setLock(draft, all, lock),
      `${all.length === 1 ? WIDGETS[all[0]].label : `${all.length} widgets`} ${lock ? 'locked' : 'unlocked'}`,
    );
  };
  const group = () => {
    const next = groupItems(draft, chosenIds);
    commit(next, next ? `${chosenIds.length} widgets grouped` : 'Select two or more widgets to group');
  };
  const ungroupChosen = () => {
    const next = chosen.reduce((l, g) => (g.g ? ungroup(l, g.i) : l), draft);
    commit(next, 'Group taken apart');
  };
  const actions = selectionActions(chosen);

  const onTileKey = (id: WidgetId) => (event: React.KeyboardEvent) => {
    if (event.key === 'l' || event.key === 'L') {
      event.preventDefault();
      toggleLock([id]);
      return;
    }
    const locked = isLocked(draft.find((g) => g.i === id)!);
    const refuses = ['Delete', 'Backspace', 'c', 'C', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    if (
      locked &&
      refuses.includes(event.key) &&
      (event.key.startsWith('Arrow') || canRemove(id) || /c/i.test(event.key))
    ) {
      event.preventDefault();
      refuseLocked(id);
      return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && canRemove(id)) {
      event.preventDefault();
      remove(id);
      return;
    }
    if (event.key === 'a' || event.key === 'A') {
      event.preventDefault();
      setStyling({ id, anchor: event.currentTarget as HTMLElement });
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
    const grouped = membersOf(draft, id).length > 1;
    const resize = grouped ? resizeGroup : resizeWidget;
    const next = event.shiftKey
      ? resize(draft, id, { w: g.w + dx, h: g.h + dy }, cols, rows)
      : grouped
        ? moveGroup(draft, id, { dx, dy }, cols, rows)
        : moveWidget(draft, id, { x: g.x + dx, y: g.y + dy, w: g.w, h: g.h }, cols, rows);
    commit(next, next ? describePlace(next.find((d) => d.i === id)!) : `${WIDGETS[id].label} cannot go further`);
  };

  // Core widgets that were taken off come back; the ones their own setting hides stay hidden.
  const resetTarget = () => {
    const stillHidden = [...hidden].filter(([id, why]) => !(why === 'off' && !isFlagged(id))).map(([id]) => id);
    return layoutFor({ ...defaultLayout, ...resetPatch(shape) }, shape, new Set<string>(stillHidden));
  };
  const reset = () => {
    const restore = onResetShared?.();
    commit(resetTarget(), 'Widgets back in their default places', restore);
  };
  const atDefault = JSON.stringify(draft) === JSON.stringify(resetTarget());

  const outline = styled && preview && preview !== 'rest' ? modeRect(styled, preview, cols, rows) : null;
  const rowHeight = Math.max(1, (height - EDIT_STRIP - 2 * GRID_PADDING - (rows - 1) * GRID_GAP) / rows);
  const colWidth = (width - 2 * GRID_PADDING - (cols - 1) * GRID_GAP) / cols;

  const gridLayout = draft.map((g) => ({
    ...g,
    minW: WIDGETS[g.i].minW,
    minH: WIDGETS[g.i].minH,
    moved: flip,
    // A locked tile is not picked up or stretched.
    isDraggable: !isLocked(g),
    isResizable: !isLocked(g),
  }));

  return (
    <>
      {drag && (
        <>
          <div className="grid-guide grid-guide-v" data-state={drag.x ?? 'far'} aria-hidden="true" />
          <div className="grid-guide grid-guide-h" data-state={drag.y ?? 'far'} aria-hidden="true" />
        </>
      )}
      <div className="grid-edit-toolbar glass-panel" role="toolbar" aria-label="Arrange widgets">
        <details className="grid-edit-help">
          <summary aria-label="How to arrange widgets" title="How to arrange widgets">
            <Info size={16} aria-hidden="true" />
          </summary>
          <p className="grid-edit-help-text glass-panel">
            Drag to move; near the middle a widget snaps to the centre. Drop on a widget to swap, drag a corner to
            resize. Keys: arrows move, Shift+arrows resize, C centres, L locks, A opens appearance, Delete removes.
            Click selects (Shift adds); grouped widgets move together.
          </p>
        </details>
        <span className="grid-edit-sep" aria-hidden="true" />
        <div className="grid-edit-group-box" role="group" aria-label="Arrange">
          <AddWidgetTray addable={addable} waiting={waiting} onAdd={add} />
          <LockToggle
            locked={chosen.length > 0 && chosen.every(isLocked)}
            disabled={chosen.length === 0}
            onToggle={() => toggleLock(chosenIds)}
          />
          <GroupButtons {...actions} onGroup={group} onUngroup={ungroupChosen} />
        </div>
        <span className="grid-edit-sep" aria-hidden="true" />
        <div className="grid-edit-group-box" role="group" aria-label="History">
          <button
            type="button"
            className="grid-edit-btn"
            data-variant="ghost"
            onClick={() => canUndo && undo()}
            aria-disabled={!canUndo}
            title={canUndo ? 'Undo the last change' : 'Nothing to undo yet'}
          >
            <Undo2 size={14} aria-hidden="true" />
            Undo
          </button>
          <ResetButton onReset={reset} changed={!atDefault} />
        </div>
        <span className="grid-edit-sep" aria-hidden="true" />
        <button
          type="button"
          className="grid-edit-btn grid-edit-done"
          data-variant="primary"
          ref={doneRef}
          onClick={finish}
        >
          Done
        </button>
      </div>
      <p className="sr-only" role="status">
        {message}
      </p>
      {refused && (
        <div className="grid-edit-toast glass-panel" role="alert">
          <span>{refused}</span>
        </div>
      )}
      {toast && (
        <div className="grid-edit-toast glass-panel" role="group" aria-label="Locked">
          <span>{toast.text}</span>
          <button
            type="button"
            className="grid-edit-btn"
            onClick={() => {
              toggleLock([toast.id]);
              setToast(null);
              setShake(null);
            }}
          >
            <LockOpen size={14} aria-hidden="true" />
            Unlock
          </button>
        </div>
      )}
      <ReactGridLayout
        width={width}
        layout={gridLayout}
        gridConfig={{
          cols,
          // The same rows in less height, so the toolbar below covers nothing.
          rowHeight,
          margin: [GRID_GAP, GRID_GAP],
          containerPadding: [GRID_PADDING, GRID_PADDING],
          maxRows: rows,
        }}
        dragConfig={{
          enabled: true,
          bounded: true,
          cancel: '.grid-edit-lock, .grid-edit-group, .grid-edit-ungroup, .tile-toolbar',
        }}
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
            {...tileProps(g, draft, alignFor(g), { className: 'grid-edit-tile' })}
            tabIndex={0}
            data-selected={picked.has(g.i) || undefined}
            data-locked={isLocked(g) || undefined}
            data-shake={shake === g.i || undefined}
            data-group={g.g}
            onPointerDown={(event) => {
              press.current = isLocked(g) ? { id: g.i, x: event.clientX, y: event.clientY } : null;
            }}
            onPointerMove={(event) => {
              const p = press.current;
              if (!p || p.id !== g.i || Math.hypot(event.clientX - p.x, event.clientY - p.y) < 6) return;
              press.current = null;
              refuseLocked(g.i, `${lockedNotice(WIDGETS[g.i].label)}: unlock it first`);
            }}
            onPointerUp={() => (press.current = null)}
            onPointerCancel={() => (press.current = null)}
            aria-label={`${describePlace(g)}${isLocked(g) ? ', locked' : ''}${g.g ? ', grouped' : ''}. Arrows move, Shift and arrows resize, C centres, L locks, A appearance${canRemove(g.i) ? ', Delete removes' : ''}.`}
            onClick={(event) => select(g.i, event.shiftKey)}
            onKeyDown={onTileKey(g.i)}
          >
            <span className="grid-edit-frame" aria-hidden="true" />
            <TileControls
              item={g}
              onPosition={(p) => setPosition(g.i, p)}
              onDirection={(d) => setDirection(g.i, d)}
              onAppearance={(anchor) => setStyling({ id: g.i, anchor })}
              onRemove={() => remove(g.i)}
            />
            <div className="grid-edit-content" inert>
              <ErrorBoundary name={WIDGETS[g.i].label} silent>
                {WIDGET_CONTENT[g.i]()}
              </ErrorBoundary>
            </div>
          </div>
        ))}
      </ReactGridLayout>
      {groupHulls(draft).map((h) => (
        <div
          key={h.group}
          className="grid-edit-hull"
          aria-hidden="true"
          style={{
            left: GRID_PADDING + h.x * (colWidth + GRID_GAP) - HULL_PAD,
            top: GRID_PADDING + h.y * (rowHeight + GRID_GAP) - HULL_PAD,
            width: h.w * colWidth + (h.w - 1) * GRID_GAP + 2 * HULL_PAD,
            height: h.h * rowHeight + (h.h - 1) * GRID_GAP + 2 * HULL_PAD,
          }}
        >
          <span className="grid-edit-hull-chip">Group ({h.count})</span>
        </div>
      ))}
      {outline && (
        <div
          className="grid-edit-mode-outline"
          aria-hidden="true"
          data-mode={preview}
          style={{
            ...(radiusOf(styled?.ap) === undefined ? {} : { '--ap-rr': radiusOf(styled?.ap) }),
            left: GRID_PADDING + outline.x * (colWidth + GRID_GAP),
            top: GRID_PADDING + outline.y * (rowHeight + GRID_GAP),
            width: outline.w * colWidth + (outline.w - 1) * GRID_GAP,
            height: outline.h * rowHeight + (outline.h - 1) * GRID_GAP,
          }}
        >
          <span className="grid-edit-mode-badge">{preview === 'hover' ? 'Hover size' : 'Open size'}</span>
        </div>
      )}
      {styling && styled && (
        <AppearanceEditor
          item={styled}
          anchor={styling.anchor}
          onChange={(ap) =>
            commit(withAppearance(draft, styling.id, ap), `${WIDGETS[styling.id].label}: appearance changed`)
          }
          onLayer={(patch) =>
            commit(
              // Back in the grid: a tile that covers others needs a free spot, or the change is refused.
              patch.ov === false ? putBackInGrid(draft, styling.id, cols, rows) : withLayer(draft, styling.id, patch),
              patch.ov === false
                ? `${WIDGETS[styling.id].label}: back in the grid`
                : `${WIDGETS[styling.id].label}: ${patch.z === undefined ? 'floats above other widgets' : `layer ${patch.z}`}`,
            )
          }
          onModes={(m) => commit(withModes(draft, styling.id, m), `${WIDGETS[styling.id].label}: size modes changed`)}
          onPreview={setPreview}
          onClose={closeStyling}
        />
      )}
    </>
  );
}
