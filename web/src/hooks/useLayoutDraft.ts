import { useCallback, useEffect, useRef, useState } from 'react';
import type { GridItem } from '../lib/dashboard-grid';

const SAVE_DELAY_MS = 800;
/** Undo steps kept. */
const HISTORY = 50;

/**
 * The layout being edited (#591): every change goes through `commit`, which
 * keeps an undo step and saves a moment after the last change (`flush` saves
 * now; unmounting flushes too). A change may name what else to undo with it. `commit(null, …)` is a refused move: the
 * draft stays, and `flip` toggles so react-grid-layout - which ignores a
 * layout prop equal to its last one - takes the draft back.
 */
/** One undo step: the draft before a change, and what else the change switched (a widget turned off or on) to switch back. */
interface Step {
  layout: GridItem[];
  onUndo?: () => void;
}

export function useLayoutDraft(
  layout: GridItem[],
  /** `seen`: every widget this editor has had on screen. */
  onSave: (drawn: GridItem[], seen: ReadonlySet<string>) => string | void,
) {
  const [draft, setDraft] = useState(layout);
  const [history, setHistory] = useState<Step[]>([]);
  const [refusals, setRefusals] = useState(0);
  const [message, setMessage] = useState('');
  /** Why the last save was refused (the layout would not fit sync storage); cleared by the next change. */
  const [refused, setRefused] = useState('');
  const pending = useRef<GridItem[] | null>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const g of draft) seen.current.add(g.i);
  }, [draft]);

  const flush = useCallback(() => {
    if (pending.current) {
      const why = onSave(pending.current, seen.current);
      if (why) {
        setRefused(why);
        setMessage(why);
      }
    }
    pending.current = null;
  }, [onSave]);

  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, flush]);
  useEffect(() => flush, [flush]);
  // A reload or a closed tab unmounts nothing: the change still waiting is saved as the page goes.
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [flush]);

  const commit = useCallback(
    (next: GridItem[] | null, said: string, onUndo?: () => void) => {
      setMessage(said);
      setRefused('');
      if (!next) {
        setRefusals((n) => n + 1);
        return;
      }
      setHistory((h) => [...h.slice(-(HISTORY - 1)), { layout: draft, onUndo }]);
      setDraft(next);
      pending.current = next;
    },
    [draft],
  );

  const undo = useCallback(() => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((h) => h.slice(0, -1));
    setDraft(previous.layout);
    pending.current = previous.layout;
    previous.onUndo?.();
    setMessage('Undone');
    setRefused('');
  }, [history]);

  return { draft, message, refused, commit, undo, flush, canUndo: history.length > 0, flip: refusals % 2 === 1 };
}
