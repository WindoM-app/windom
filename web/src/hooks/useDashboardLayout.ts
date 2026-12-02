import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSettings, useSettingsSection } from '../contexts/SettingsContext';
import {
  defaultLayout,
  gridShape,
  layoutFor,
  type GridItem,
  type GridShape,
  type LayoutSettings,
} from '../lib/dashboard-grid';
import { LAYOUT_EVENT, SETTINGS_EVENT } from '../lib/settings-events';

function windowSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/**
 * The grid that fits this window, where each widget sits on it, and whether
 * the user is arranging them (#591). Edit mode starts with LAYOUT_EVENT.EDIT.
 */
export function useDashboardLayout(): {
  shape: GridShape;
  layout: GridItem[];
  width: number;
  editing: boolean;
  stopEditing: () => void;
  save: (patch: Partial<LayoutSettings>) => void;
} {
  const stored = useSettingsSection('layout') ?? defaultLayout;
  const { update } = useSettings();
  const [size, setSize] = useState(windowSize);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const onResize = () => setSize(windowSize());
    const onEdit = () => {
      document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.CLOSE));
      setEditing(true);
    };
    window.addEventListener('resize', onResize);
    document.addEventListener(LAYOUT_EVENT.EDIT, onEdit);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener(LAYOUT_EVENT.EDIT, onEdit);
    };
  }, []);

  const shape = useMemo(() => gridShape(size.width, size.height), [size.width, size.height]);
  const layout = useMemo(() => layoutFor(stored, shape), [stored, shape]);
  const stopEditing = useCallback(() => setEditing(false), []);
  // A hand-made layout no longer matches the template it came from.
  const save = useCallback(
    (patch: Partial<LayoutSettings>) => void update('layout', { ...patch, template: '' }),
    [update],
  );
  return { shape, layout, width: size.width, editing, stopEditing, save };
}
