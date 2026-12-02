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

/** The grid that fits this window and where each widget sits on it (#591). */
export function useGridLayout(): { shape: GridShape; layout: GridItem[]; width: number } {
  const stored = useSettingsSection('layout') ?? defaultLayout;
  const [size, setSize] = useState(windowSize);

  useEffect(() => {
    const onResize = () => setSize(windowSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const shape = useMemo(() => gridShape(size.width, size.height), [size.width, size.height]);
  const layout = useMemo(() => layoutFor(stored, shape), [stored, shape]);
  return { shape, layout, width: size.width };
}

/**
 * The sidebar sections drawn on the grid in this window. A pinned section the
 * grid has no room for here (a narrow window, say) stays in the sidebar (#599).
 */
export function useSectionsOnGrid(): Set<string> {
  const { layout } = useGridLayout();
  return useMemo(() => new Set(layout.map((g) => g.i)), [layout]);
}

/** The grid plus edit mode, which starts with LAYOUT_EVENT.EDIT. */
export function useDashboardLayout(): {
  shape: GridShape;
  layout: GridItem[];
  width: number;
  editing: boolean;
  stopEditing: () => void;
  save: (patch: Partial<LayoutSettings>) => void;
} {
  const { shape, layout, width } = useGridLayout();
  const { update } = useSettings();
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const onEdit = () => {
      document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.CLOSE));
      setEditing(true);
    };
    document.addEventListener(LAYOUT_EVENT.EDIT, onEdit);
    return () => document.removeEventListener(LAYOUT_EVENT.EDIT, onEdit);
  }, []);

  const stopEditing = useCallback(() => setEditing(false), []);
  // A hand-made layout no longer matches the template it came from.
  const save = useCallback(
    (patch: Partial<LayoutSettings>) => void update('layout', { ...patch, template: '' }),
    [update],
  );
  return { shape, layout, width, editing, stopEditing, save };
}
