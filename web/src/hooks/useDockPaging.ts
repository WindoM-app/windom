import { useCallback, useEffect, useState, type RefObject } from 'react';

/** One dock row's height: the dock scrolls exactly one row at a time. */
export const DOCK_ROW_HEIGHT = 44;

// Smooth scrolling is motion: honour prefers-reduced-motion (WCAG 2.3.3).
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/**
 * The dock's rows as pages: which row is in view, a way to show one, and a
 * wheel that moves exactly one row per notch. In edit mode every row is shown,
 * so the wheel scrolls normally (`editingRef` is read at event time).
 */
export function useDockPaging(
  rowsRef: RefObject<HTMLElement | null>,
  rowCount: number,
  editingRef: RefObject<boolean>,
) {
  const [activeRow, setActiveRow] = useState(0);

  const scrollToRow = useCallback(
    (index: number) => {
      rowsRef.current?.scrollTo?.({ top: index * DOCK_ROW_HEIGHT, behavior: scrollBehavior() });
    },
    [rowsRef],
  );

  // Which row is visible, from the scroll position.
  useEffect(() => {
    const el = rowsRef.current;
    if (!el) return;
    const onScroll = () => setActiveRow(Math.round(el.scrollTop / DOCK_ROW_HEIGHT));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [rowsRef]);

  useEffect(() => {
    const el = rowsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (editingRef.current) return;
      e.preventDefault();
      const direction = e.deltaY > 0 ? 1 : -1;
      setActiveRow((prev) => {
        const next = Math.max(0, Math.min(rowCount - 1, prev + direction));
        el.scrollTo({ top: next * DOCK_ROW_HEIGHT, behavior: scrollBehavior() });
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [rowsRef, rowCount, editingRef]);

  return { activeRow, scrollToRow };
}
