import { useCallback, useEffect, useRef, useState } from 'react';
import type { GridItem } from '../lib/dashboard-grid';

const SAVE_DELAY_MS = 800;
/** Undo steps kept. */
const HISTORY = 50;

/**
 * The layout being edited (#591): every change goes through `commit`, which
 * keeps an undo step and saves a moment after the last change (`flush` saves
 * now; unmounting flushes too). `commit(null, …)` is a refused move: the
 * draft stays, and `flip` toggles so react-grid-layout - which ignores a
 * layout prop equal to its last one - takes the draft back.
 */
export function useLayoutDraft(layout: GridItem[], onSave: (drawn: GridItem[]) => void) {
  const [draft, setDraft] = useState(layout);
  const [history, setHistory] = useState<GridItem[][]>([]);
  const [refusals, setRefusals] = useState(0);
  const [message, setMessage] = useState('');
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

  const commit = useCallback(
    (next: GridItem[] | null, said: string) => {
      setMessage(said);
      if (!next) {
        setRefusals((n) => n + 1);
        return;
      }
      setHistory((h) => [...h.slice(-(HISTORY - 1)), draft]);
      setDraft(next);
      pending.current = next;
    },
    [draft],
  );

  const undo = useCallback(() => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((h) => h.slice(0, -1));
    setDraft(previous);
    pending.current = previous;
    setMessage('Undone');
  }, [history]);

  return { draft, message, commit, undo, flush, canUndo: history.length > 0, flip: refusals % 2 === 1 };
}
