import { useEffect, useMemo, useState } from 'react';
import { useSettingsSection } from '../contexts/SettingsContext';
import { defaultLayout, gridShape, layoutFor, type GridItem, type GridShape } from '../lib/dashboard-grid';

function windowSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** The grid that fits this window and where each widget sits on it (#591). */
export function useDashboardLayout(): { shape: GridShape; layout: GridItem[] } {
  const stored = useSettingsSection('layout') ?? defaultLayout;
  const [size, setSize] = useState(windowSize);

  useEffect(() => {
    const onResize = () => setSize(windowSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const shape = useMemo(() => gridShape(size.width, size.height), [size.width, size.height]);
  const layout = useMemo(() => layoutFor(stored, shape), [stored, shape]);
  return { shape, layout };
}
