import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { LAYOUT_EVENT } from '../lib/settings-events';

export const HOLD_MS = 500;
/** A pointer that travels this far is dragging or scrolling, not holding. */
const SLOP = 8;
/** Things that already do something of their own when pressed and held. */
const OWN_PRESS =
  'a, button, input, textarea, select, iframe, [contenteditable="true"], [role="button"], [role="slider"]';

/** The release that ends a hold must not also click what was held. */
function swallowNextClick() {
  const swallow = (e: Event) => e.stopPropagation();
  window.addEventListener('click', swallow, { capture: true, once: true });
  // The click, if there is one, comes right after the release.
  const forget = () => setTimeout(() => window.removeEventListener('click', swallow, true));
  document.addEventListener('pointerup', forget, { once: true });
}

/** Press and hold on a widget to start arranging. Returns the handlers for the grid. */
export function useHoldToEdit(active: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const from = useRef({ x: 0, y: 0 });

  const cancel = useCallback(() => clearTimeout(timer.current), []);
  useEffect(() => {
    // A release anywhere ends the hold, also outside the widget it started on.
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('scroll', cancel, true);
    return () => {
      cancel();
      document.removeEventListener('pointerup', cancel);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('scroll', cancel, true);
    };
  }, [cancel]);

  if (!active) return {};
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      cancel();
      const target = event.target as Element;
      if (event.button !== 0 || !target.closest('.grid-tile') || target.closest(OWN_PRESS)) return;
      from.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        swallowNextClick();
        window.getSelection()?.removeAllRanges();
        document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT));
      }, HOLD_MS);
    },
    onPointerMove: (event: ReactPointerEvent) => {
      if (Math.hypot(event.clientX - from.current.x, event.clientY - from.current.y) > SLOP) cancel();
    },
  };
}
