/**
 * Templates (#591): a whole new tab in one click - where every widget sits on
 * the grid, which widgets show, and how the clock looks. Built-in ones are
 * below; the user's own are stored in settings `templates.saved`.
 */
import { defaultSettings, type Settings } from '../types/settings';
import { EXTRA_PREFIX, NARROW_PREFIX, SYNC_BUDGET_BYTES, bytesOf, sideEntries } from './template-storage';
import { LAYOUT_VERSION, migrateLayout, scaleItems, stampLayout } from './grid-engine/migrate';
import {
  BIG_COLS,
  COMPOSED_COARSE,
  SMALL_COLS,
  STORED_ROWS,
  sanitizeLayout,
  type GridItem,
  type LayoutSettings,
  type SavedTemplate,
  type TemplateSettings,
  type WidgetId,
  type OptionalWidgetId,
  isOptional,
} from './dashboard-grid';

export interface SettingsTemplate {
  id: string;
  name: string;
  description: string;
  accent: string;
  settings: TemplateSettings;
  /** Positions for the wide layout; widgets left out keep their default places where free. */
  layout: GridItem[];
  /** Optional widgets it puts on the grid (they leave the sidebar). */
  pinned?: OptionalWidgetId[];
  /** Core widgets with no setting of their own that it hides (`layout.off`); applying it sets exactly these. */
  off?: WidgetId[];
}

/** Core widgets with no setting of their own: a template that leaves them out hides them. */
const HIDE_EXTRAS: WidgetId[] = ['spotify', 'finance', 'player'];

/** At most this many templates can be saved here. A merge with the account may hold more; none is dropped. */
export const MAX_SAVED_TEMPLATES = 6;

/** Written in the coarse grid's cells (32 x 18), which reads better; expanded below. */
const COARSE_TEMPLATES: SettingsTemplate[] = [
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'Clean slate - just the clock.',
    off: HIDE_EXTRAS,
    accent: '#6366f1',
    settings: {
      clock: { style: 'default', weight: 200, size: 140, showDate: false },
      weather: { show: false },
      widgets: { showLinks: false, showFocus: false, showQuotes: false },
    },
    layout: [{ i: 'clock', x: 6, y: 5, w: 20, h: 8 }],
  },
  {
    id: 'productivity',
    name: 'Productivity',
    description: 'Clock in the corner, links and focus up front.',
    accent: '#22d3ee',
    settings: {
      clock: { style: 'default', weight: 200, size: 120, showDate: true },
      weather: { show: true },
      widgets: { showLinks: true, showFocus: true, showQuotes: false },
    },
    layout: [
      { i: 'weather', x: 0, y: 0, w: 6, h: 2 },
      { i: 'links', x: 7, y: 0, w: 11, h: 2 },
      { i: 'spotify', x: 18, y: 0, w: 9, h: 2 },
      { i: 'clock', x: 1, y: 3, w: 12, h: 5 },
      { i: 'focus', x: 9, y: 9, w: 14, h: 4 },
      { i: 'finance', x: 24, y: 3, w: 7, h: 10 },
      { i: 'search', x: 9, y: 13, w: 14, h: 2 },
      { i: 'todo', x: 1, y: 9, w: 7, h: 7 },
    ],
    pinned: ['search', 'todo'],
  },
  {
    id: 'inspiration',
    name: 'Inspiration',
    description: 'The daily quote front and center.',
    off: HIDE_EXTRAS,
    accent: '#f59e0b',
    settings: {
      clock: { style: 'glass', weight: 100, size: 110, showDate: false },
      weather: { show: false },
      widgets: { showLinks: false, showFocus: false, showQuotes: true },
    },
    layout: [
      { i: 'clock', x: 10, y: 1, w: 12, h: 4 },
      { i: 'quote', x: 4, y: 6, w: 24, h: 6 },
    ],
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    description: 'Everything on. Max info density.',
    accent: '#4ade80',
    settings: {
      clock: { style: 'default', weight: 400, size: 100, showDate: true },
      weather: { show: true },
      widgets: { showLinks: true, showFocus: true, showQuotes: true },
    },
    layout: [
      ...COMPOSED_COARSE,
      { i: 'todo', x: 25, y: 3, w: 7, h: 6 },
      { i: 'calendar', x: 25, y: 9, w: 7, h: 5 },
      { i: 'finance', x: 1, y: 4, w: 7, h: 9 },
      { i: 'player', x: 0, y: 14, w: 2, h: 2, m: { h: [8, 0], o: [12, 4], an: 'sw' } },
    ],
    pinned: ['todo', 'calendar'],
  },
  {
    id: 'night',
    name: 'Night Owl',
    description: 'Bold outline clock and your focus, nothing else.',
    off: HIDE_EXTRAS,
    accent: '#a78bfa',
    settings: {
      clock: { style: 'outline', weight: 100, size: 130, showDate: false, color: '#a78bfa' },
      weather: { show: false },
      widgets: { showLinks: false, showFocus: true, showQuotes: false },
    },
    layout: [
      { i: 'clock', x: 6, y: 4, w: 20, h: 8 },
      { i: 'focus', x: 8, y: 12, w: 16, h: 4 },
    ],
  },
  {
    id: 'focus-only',
    name: 'Deep Focus',
    description: 'Just your intention for today.',
    off: HIDE_EXTRAS,
    accent: '#fb7185',
    settings: {
      clock: { style: 'default', weight: 200, size: 90, showDate: false },
      weather: { show: false },
      widgets: { showLinks: false, showFocus: true, showQuotes: false },
    },
    layout: [
      { i: 'clock', x: 12, y: 1, w: 8, h: 3 },
      { i: 'focus', x: 6, y: 6, w: 20, h: 6 },
    ],
  },
];

export const TEMPLATES: SettingsTemplate[] = COARSE_TEMPLATES.map((t) => ({ ...t, layout: scaleItems(t.layout) }));

/** Whether every one of these templates can be stored: each part of one has to fit a sync item. */
export function templatesFit(saved: readonly SavedTemplate[]): boolean {
  return saved.every((t) => {
    const { wide, narrow } = sideEntries(t);
    return (
      bytesOf(EXTRA_PREFIX + t.id, { ...wide, ord: 99 }) <= SYNC_BUDGET_BYTES &&
      (narrow === undefined || bytesOf(NARROW_PREFIX + t.id, narrow) <= SYNC_BUDGET_BYTES)
    );
  });
}

/** Whether the live `layout` section still fits one sync item: 12 styled, locked, grouped tiles in both lists can pass 8 KB. */
export function layoutFits(layout: LayoutSettings): boolean {
  return bytesOf('layout', layout) <= SYNC_BUDGET_BYTES;
}

/**
 * Every setting a template decides, with the default for what it leaves out, so the page after
 * applying is the picture of the template and nothing of the previous one is left (a purple clock).
 * The greeting is the exception: a template that does not mention it leaves it as it is.
 */
export function templateValues(settings: TemplateSettings) {
  const { style, weight, size, showDate, color } = { ...defaultSettings.clock, ...settings.clock };
  return {
    clock: { style, weight, size, showDate, color },
    weather: { show: settings.weather?.show ?? true },
    widgets: {
      showLinks: settings.widgets?.showLinks ?? true,
      showFocus: settings.widgets?.showFocus ?? true,
      showQuotes: settings.widgets?.showQuotes ?? true,
    },
    ...(settings.general?.showGreeting === undefined
      ? {}
      : { general: { showGreeting: settings.general.showGreeting } }),
  };
}

type Applied = Pick<SettingsTemplate, 'id' | 'settings' | 'layout' | 'pinned' | 'off'> & Pick<SavedTemplate, 'small'>;

/** The settings patch that applies a template, built-in or saved. */
export function applyTemplate(template: Applied, current: LayoutSettings): Partial<Settings> {
  const pinned = (template.pinned ?? []).filter(isOptional);
  // A template that says nothing about narrow windows leaves that arrangement alone.
  const small =
    template.small === undefined
      ? (migrateLayout(current).small ?? [])
      : template.small.length
        ? sanitizeLayout(template.small, SMALL_COLS, STORED_ROWS, true, pinned)
        : [];
  return {
    // Partial sections: the write merges each over what is stored.
    ...(templateValues(template.settings) as unknown as Partial<Settings>),
    layout: {
      ...current,
      ...stampLayout({ items: sanitizeLayout(template.layout, BIG_COLS, STORED_ROWS, false, pinned), small }, current),
      pinned,
      // Exactly what the template hides, not what the page had hidden before.
      off: [...(template.off ?? [])],
      template: template.id,
    },
  };
}

/** At most `max` UTF-16 units without cutting a character in half: the server's database refuses half an emoji. */
function clip(text: string, max: number): string {
  let out = '';
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

/** What a saved template keeps of the current settings. */
export function captureTemplate(settings: Settings, name: string, id: string): SavedTemplate {
  const { style, weight, size, showDate, color } = settings.clock;
  const layout = migrateLayout(settings.layout);
  return {
    id,
    name: clip(name.trim(), 40),
    v: LAYOUT_VERSION,
    items: sanitizeLayout(layout.items, BIG_COLS, STORED_ROWS, false, settings.layout.pinned),
    small: layout.small?.length
      ? sanitizeLayout(layout.small, SMALL_COLS, STORED_ROWS, true, settings.layout.pinned)
      : [],
    pinned: [...(settings.layout.pinned ?? [])],
    ...(settings.layout.off?.length ? { off: [...settings.layout.off] } : {}),
    settings: {
      clock: { style, weight, size, showDate, color },
      weather: { show: settings.weather.show },
      widgets: {
        showLinks: settings.widgets.showLinks,
        showFocus: settings.widgets.showFocus,
        showQuotes: settings.widgets.showQuotes,
      },
      general: { showGreeting: settings.general.showGreeting },
    },
  };
}

/** Which widgets a template shows, for its preview. Widgets it does not decide on are left out. */
export function shownInTemplate(settings: TemplateSettings, pinned: readonly WidgetId[] = []): Set<WidgetId> {
  const shown = new Set<WidgetId>(['clock', ...pinned]);
  if (settings.weather?.show !== false) shown.add('weather');
  if (settings.widgets?.showLinks !== false) shown.add('links');
  if (settings.widgets?.showFocus !== false) shown.add('focus');
  if (settings.widgets?.showQuotes !== false) shown.add('quote');
  return shown;
}

/** "Work" taken: "Work 2", "Work 3"... so two cards never share a name. */
export function uniqueName(wanted: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  if (!lower.has(wanted.toLowerCase())) return wanted;
  for (let n = 2; ; n++) {
    const candidate = `${clip(wanted, 40 - String(n).length - 1)} ${n}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
}
