import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent } from 'react';
import type { SizeMode } from '../lib/grid-engine/modes';

/** What a click on these does for itself; it never toggles the size. */
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="slider"], [data-keeps-mode]';

const keyboardFocus = (el: EventTarget): boolean => {
  try {
    return el instanceof Element && el.matches(':focus-visible');
  } catch {
    return true;
  }
};

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

/**
 * The state behind a widget with size modes (#647): `rest`, `hover` (pointer
 * over it, or keyboard focus inside it) and `open` (a click or tap on its
 * background toggles it; Escape or a click elsewhere closes it). A click on a
 * control inside never toggles. `pin` holds one mode whatever the pointer does,
 * for content that cannot work small (an embedded player).
 *
 * `props` goes on the box: `data-mode` for the stylesheet, `aria-expanded`
 * for the open state, and `data-reduced` when the user wants no motion.
 */
export function useSizeMode({ pin }: { pin?: SizeMode } = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: globalThis.PointerEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      setFocus(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  let mode: SizeMode = 'rest';
  if (open) mode = 'open';
  else if (hover || focus) mode = 'hover';
  if (pin) mode = pin;

  const props = {
    ref,
    'data-mode': mode,
    'aria-expanded': mode === 'open',
    ...(prefersReducedMotion() ? { 'data-reduced': 'true' } : {}),
    onPointerEnter: (e: PointerEvent) => e.pointerType !== 'touch' && setHover(true),
    onPointerLeave: () => setHover(false),
    onFocus: (e: FocusEvent) => setFocus(keyboardFocus(e.target)),
    onBlur: (e: FocusEvent) => {
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setFocus(false);
    },
    onClick: (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(INTERACTIVE)) return;
      setOpen((o) => !o);
    },
  };
  return { mode, props };
}
