/**
 * Offers a pending choice between two layouts: on load, when one is raised in this tab, and - once
 * the window has been closed - as a note with a way back to it.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useSettings } from '../../contexts/SettingsContext';
import { localStore } from '../../lib/chrome-storage';
import { CONFLICT_EVENT, CONFLICT_KEYS, clearConflict, nextConflict, type Conflict } from '../../lib/conflicts';
import { lookOf, sameLook } from '../../lib/look';
import { getStoreSnapshot } from '../../lib/settings-store';
import './conflict.css';

// The window and its pictures are loaded only when there is something to ask.
const ConflictDialog = lazy(() => import('./ConflictDialog').then((m) => ({ default: m.ConflictDialog })));

export function ConflictHost() {
  const { loaded } = useSettings();
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async (raise: boolean) => {
    const next = await nextConflict();
    // The two have come to agree (an edit, or a choice made elsewhere): nothing to ask.
    if (next && sameLook(lookOf(getStoreSnapshot()), next.other)) {
      await clearConflict(next.kind);
      return;
    }
    setConflict(next);
    if (!next) setOpen(false);
    else if (raise) setOpen(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    void refresh(true);
    const onRaised = (e: Event) => void refresh((e as CustomEvent<{ raised: boolean }>).detail.raised);
    window.addEventListener(CONFLICT_EVENT, onRaised);
    const unsubscribe = localStore.onChange((changes) => {
      if (Object.values(CONFLICT_KEYS).some((k) => k in changes)) void refresh(false);
    });
    return () => {
      window.removeEventListener(CONFLICT_EVENT, onRaised);
      unsubscribe();
    };
  }, [loaded, refresh]);

  const close = useCallback(() => setOpen(false), []);

  if (!conflict) return null;
  if (!open) {
    return (
      <div className="conflict-note" role="status">
        <span>Two layouts are waiting for your choice.</span>
        <button type="button" className="tpl-btn tpl-btn-primary" onClick={() => setOpen(true)}>
          Compare
        </button>
      </div>
    );
  }
  return (
    <Suspense>
      <ConflictDialog key={conflict.kind} conflict={conflict} onClose={close} />
    </Suspense>
  );
}
