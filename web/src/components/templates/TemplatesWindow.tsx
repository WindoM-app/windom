import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { LAYOUT_EVENT } from '../../lib/settings-events';

// The window and its pictures are loaded only when someone opens it.
const TemplatesDialog = lazy(() => import('./TemplatesDialog').then((m) => ({ default: m.TemplatesDialog })));

export function TemplatesWindow() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    document.addEventListener(LAYOUT_EVENT.TEMPLATES, show);
    return () => document.removeEventListener(LAYOUT_EVENT.TEMPLATES, show);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  if (!open) return null;
  return (
    <Suspense>
      <TemplatesDialog onClose={close} />
    </Suspense>
  );
}
