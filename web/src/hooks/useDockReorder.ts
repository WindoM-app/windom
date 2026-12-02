import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { moveItem } from '../lib/quick-links';

/** How long a press must rest on an icon before it lifts (and edit mode starts). */
export const HOLD_MS = 450;
/** A pointer that travels further than this before the hold ends is a click or a scroll, not a hold. */
const SLOP_PX = 6;

interface Press {
  /** Index of the pressed link in the saved list. */
  index: number;
  x: number;
  y: number;
  pointerId: number;
  timer: number;
  lifted: boolean;
}

interface Options {
  count: number;
  editing: boolean;
  /** Called when a hold lifts an icon outside edit mode. */
  onEnterEdit: () => void;
  /** Called once on drop, with the saved index and the position it lands at. */
  onDrop: (from: number, to: number) => void;
  /** Finds the display position under a point, or null (DockBar reads its own slots). */
  slotAt: (x: number, y: number) => number | null;
}

/**
 * Hold an icon to lift it, then drag it to a new place (#dock). Outside edit
 * mode a press has to rest for HOLD_MS first, so ordinary clicks still open
 * the link; in edit mode a drag starts as soon as the pointer moves.
 *
 * While dragging, `order` is the display order (saved indices) with the lifted
 * icon in the slot it would drop into, and `ghost` is where to draw the icon
 * under the pointer. Nothing is saved until the drop.
 */
export function useDockReorder({ count, editing, onEnterEdit, onDrop, slotAt }: Options) {
  const [order, setOrder] = useState<number[] | null>(null);
  const [ghost, setGhost] = useState<{ index: number; x: number; y: number } | null>(null);
  const press = useRef<Press | null>(null);
  const orderRef = useRef<number[] | null>(null);
  const suppressClick = useRef(false);
  const latest = useRef({ count, editing, onEnterEdit, onDrop, slotAt });
  useLayoutEffect(() => {
    latest.current = { count, editing, onEnterEdit, onDrop, slotAt };
  });

  const showOrder = (next: number[] | null) => {
    orderRef.current = next;
    setOrder(next);
  };

  const end = useCallback(() => {
    const p = press.current;
    if (p) clearTimeout(p.timer);
    press.current = null;
    showOrder(null);
    setGhost(null);
  }, []);

  const lift = useCallback((p: Press, x: number, y: number) => {
    p.lifted = true;
    suppressClick.current = true;
    if (!latest.current.editing) latest.current.onEnterEdit();
    showOrder(Array.from({ length: latest.current.count }, (_, i) => i));
    setGhost({ index: p.index, x, y });
  }, []);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      if (!p.lifted) {
        if (Math.hypot(event.clientX - p.x, event.clientY - p.y) <= SLOP_PX) return;
        if (!latest.current.editing) {
          // Moved before the hold finished: a click, a text selection or a scroll.
          end();
          return;
        }
        lift(p, event.clientX, event.clientY);
      }
      event.preventDefault();
      setGhost((g) => g && { ...g, x: event.clientX, y: event.clientY });
      const target = latest.current.slotAt(event.clientX, event.clientY);
      const current = orderRef.current;
      if (target === null || !current) return;
      const at = current.indexOf(p.index);
      if (at !== target) showOrder(moveItem(current, at, target));
    };
    const onUp = (event: PointerEvent) => {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      const to = orderRef.current?.indexOf(p.index) ?? -1;
      const lifted = p.lifted;
      end();
      if (lifted && to >= 0) latest.current.onDrop(p.index, to);
      // The click that follows this pointerup must not open the link.
      if (lifted) setTimeout(() => (suppressClick.current = false), 0);
    };
    const onCancel = (event: PointerEvent) => {
      if (press.current && event.pointerId === press.current.pointerId) end();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && press.current?.lifted) {
        event.stopPropagation();
        end();
      }
    };
    document.addEventListener('pointermove', onMove, { passive: false });
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [end, lift]);

  useEffect(() => end, [end]);

  /** Pointer-down handler for the icon at saved index `index`. */
  const pressIcon = (index: number) => (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if ((event.target as Element).closest('.dock-item-menu')) return;
    end();
    const p: Press = { index, x: event.clientX, y: event.clientY, pointerId: event.pointerId, timer: 0, lifted: false };
    press.current = p;
    if (!editing) p.timer = window.setTimeout(() => lift(p, p.x, p.y), HOLD_MS);
  };

  /** True when the click that just happened ended a hold or a drag. */
  const swallowClick = () => suppressClick.current;

  return { order, ghost, pressIcon, swallowClick };
}
