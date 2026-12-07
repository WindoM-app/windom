import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSettings, useSettingsSection } from '../contexts/SettingsContext';
import {
  defaultLayout,
  gridShape,
  keptFor,
  layoutFor,
  layoutPatch,
  notDrawn,
  type GridItem,
  type GridShape,
  type LayoutSettings,
  type WidgetId,
} from '../lib/dashboard-grid';
import type { HiddenReason } from '../lib/widget-visibility';
import { useWidgetVisibility } from './useWidgetVisibility';
import { migrateLayout } from '../lib/grid-engine/migrate';
import { layoutFits } from '../lib/templates';
import { syncStorage } from '../lib/chrome-storage';
import { raiseConflict } from '../lib/conflicts';
import { lookOf, placesOf, sameLook, stable } from '../lib/look';
import type { Settings } from '../types/settings';
import { KEY_TIMESTAMPS_STORAGE_KEY } from './useSettingsCrossTab';

/** Said when an edit would take the layout past sync storage's limit per item, so it is kept off the page rather than failing to sync. */
const LAYOUT_TOO_BIG =
  'This layout is too large to save. Remove some styling, groups or size modes, or take a widget off.';
import { LAYOUT_EVENT, SETTINGS_EVENT } from '../lib/settings-events';

function windowSize() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/**
 * The grid that fits this window and where each widget sits on it (#591).
 * Widgets with nothing to show are not on it (useWidgetVisibility).
 */
function useGridLayout() {
  const raw = useSettingsSection('layout') ?? defaultLayout;
  // Layouts saved before the finer grid are read in its coordinates; the next save writes them back converted.
  const stored = useMemo(() => migrateLayout(raw), [raw]);
  const visibility = useWidgetVisibility();
  const { hidden } = visibility;
  const [size, setSize] = useState(windowSize);

  useEffect(() => {
    const onResize = () => setSize(windowSize());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const shape = useMemo(() => gridShape(size.width, size.height), [size.width, size.height]);
  const hiddenIds = useMemo(() => new Set<string>(hidden.keys()), [hidden]);
  const layout = useMemo(() => layoutFor(stored, shape, hiddenIds), [stored, shape, hiddenIds]);
  /** The patch that stores `drawn`, carrying hidden widgets' places through. */
  /** `onto`: the layout the drawn tiles are stored into. */
  const patchFor = useCallback(
    (drawn: GridItem[], seen?: ReadonlySet<string>, onto: LayoutSettings = stored) =>
      layoutPatch(drawn, shape, keptFor(onto, shape, drawn, hiddenIds, seen), onto, hiddenIds),
    [stored, shape, hiddenIds],
  );
  return { shape, layout, width: size.width, height: size.height, stored, patchFor, visibility };
}

/** Whether someone else changed the places an editor of this shape works on. */
function movedUnder(started: LayoutSettings, now: LayoutSettings, small: boolean): boolean {
  const places = (l: LayoutSettings) => {
    const pinned = [...(l.pinned ?? [])].sort();
    return stable([pinned, [...placesOf(small ? l.small : l.items, small, pinned).values()]]);
  };
  return places(started) !== places(now);
}

/** Another writer stored a layout since this editor started: keep both and ask. */
async function askAboutTabs(settings: Settings, mine: LayoutSettings): Promise<void> {
  const stamps = await syncStorage.get<Record<string, number>>(KEY_TIMESTAMPS_STORAGE_KEY, {});
  await raiseConflict({
    kind: 'tab',
    other: lookOf({ ...settings, layout: mine }),
    otherAt: Date.now(),
    liveAt: stamps?.layout,
  });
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
  height: number;
  editing: boolean;
  stopEditing: () => void;
  /** Stores the drawn layout; a reason when it would not fit sync storage and so was not stored. */
  save: (drawn: GridItem[], seen?: ReadonlySet<string>) => string | void;
  /** Reset's part outside the drawn tiles: hidden core widgets come back, the template badge goes. */
  resetShared: () => () => void;
  /** The layout's stored places, for putting a widget back where it was. */
  remembered: (id: WidgetId) => GridItem | undefined;
  hidden: Map<WidgetId, HiddenReason>;
  /** Widgets that are on but do not fit this window's grid. */
  unfit: WidgetId[];
  hide: (id: WidgetId) => void;
  show: (id: WidgetId, reason: HiddenReason) => boolean;
} {
  const { shape, layout, width, height, stored, patchFor, visibility } = useGridLayout();
  const { update, settings } = useSettings();
  // A save can come from a callback made before the newest change arrived: it reads what is stored now.
  const latest = useRef({ stored, settings });
  useLayoutEffect(() => {
    latest.current = { stored, settings };
  }, [stored, settings]);
  /** The layout as this editor last knew it. */
  const started = useRef<LayoutSettings | null>(null);
  const unfit = useMemo(
    () => notDrawn(stored, layout, new Set<string>(visibility.hidden.keys())),
    [stored, layout, visibility.hidden],
  );
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const onEdit = () => {
      document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.CLOSE));
      setEditing(true);
    };
    document.addEventListener(LAYOUT_EVENT.EDIT, onEdit);
    return () => document.removeEventListener(LAYOUT_EVENT.EDIT, onEdit);
  }, []);

  useLayoutEffect(() => {
    started.current = editing ? latest.current.stored : null;
  }, [editing]);

  const stopEditing = useCallback(() => setEditing(false), []);
  // A hand-made layout no longer matches the template it came from.
  const save = useCallback(
    (drawn: GridItem[], seen?: ReadonlySet<string>) => {
      const now = latest.current.stored;
      const patch = { ...patchFor(drawn, seen, now), template: '' };
      const next = { ...now, ...patch };
      if (!layoutFits(next)) return LAYOUT_TOO_BIG;
      const { settings } = latest.current;
      if (
        started.current &&
        movedUnder(started.current, now, shape.small) &&
        !sameLook(lookOf({ ...settings, layout: next }), lookOf({ ...settings, layout: now }))
      ) {
        void askAboutTabs(settings, next);
        setEditing(false);
        return;
      }
      if (started.current) started.current = next;
      void update('layout', patch);
    },
    [update, patchFor, shape.small],
  );
  const resetShared = useCallback(() => {
    const off = stored.off ?? [];
    void update('layout', { off: [], template: '' });
    // Undo of the reset turns the same widgets back off.
    return () => void update('layout', { off: [...off] });
  }, [update, stored.off]);
  const remembered = useCallback(
    (id: WidgetId) => (shape.small ? stored.small : stored.items)?.find((g) => g.i === id),
    [stored, shape.small],
  );
  return { shape, layout, width, height, editing, stopEditing, save, resetShared, remembered, unfit, ...visibility };
}
