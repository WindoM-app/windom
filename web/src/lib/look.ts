/**
 * The "look" of the new tab: what two copies can disagree about that a person would see - where
 * widgets sit (wide and narrow), which show, the clock, the greeting and the wallpaper. Compared by
 * meaning, never by JSON text: chrome.storage returns object keys sorted.
 */
import { defaultSettings, type Settings } from '../types/settings';
import {
  BIG_COLS,
  CORE_WIDGET_IDS,
  SMALL_COLS,
  WIDGETS,
  WIDGET_IDS,
  isOptional,
  traitsOf,
  type GridItem,
  type LayoutSettings,
  type WidgetId,
} from './dashboard-grid';
import { isNewerVersion, migrateLayout } from './grid-engine/migrate';

/** The fields that make up the look, as paths into Settings. */
const PATHS = [
  'layout.v',
  'layout.items',
  'layout.small',
  'layout.pinned',
  'layout.off',
  'layout.template',
  'clock.timeFormat',
  'clock.showSeconds',
  'clock.leadingZero',
  'clock.style',
  'clock.color',
  'clock.size',
  'clock.weight',
  'clock.showDate',
  'clock.dateFormat',
  'weather.show',
  'widgets.showLinks',
  'widgets.showFocus',
  'widgets.showQuotes',
  'general.showGreeting',
  'general.showTodo',
  'general.showHistory',
  'background.source',
  'background.unsplashCollectionId',
  'integrations.gmail.show',
  'integrations.github.show',
  'integrations.spotify.showTopTracks',
].map((p) => p.split('.'));

export const LOOK_SECTIONS = [...new Set(PATHS.map((p) => p[0]!))] as (keyof Settings)[];

/** Settings reduced to the fields above (a partial copy of Settings). */
export type Look = Partial<{ [S in keyof Settings]: Partial<Settings[S]> }>;

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);

function read(from: unknown, path: string[]): unknown {
  return path.reduce<unknown>((node, key) => (isNode(node) ? node[key] : undefined), from);
}

/** A copy of `into` with `value` at `path`. */
function put(into: Node, [key, ...rest]: string[], value: unknown): Node {
  const child = into[key!];
  return { ...into, [key!]: rest.length ? put(isNode(child) ? child : {}, rest, value) : value };
}

/** The look fields present in `source`, which may be partial (a server copy). */
export function pickLook(source: Partial<Settings>): Look {
  let out: Node = {};
  for (const path of PATHS) {
    const value = read(source, path);
    if (value !== undefined) out = put(out, path, value);
  }
  // A server layout with places but no version is from before the finer grid.
  const layout = out.layout as Node | undefined;
  if (layout?.items && layout.v === undefined) layout.v = 1;
  return out as Look;
}

export const lookOf = (settings: Settings): Look => pickLook(settings);

export function withLook(settings: Settings, look: Look): Settings {
  let out = settings as unknown as Node;
  for (const path of PATHS) {
    const value = read(look, path);
    if (value !== undefined) out = put(out, path, value);
  }
  return out as unknown as Settings;
}

function drop(from: Node, [key, ...rest]: string[]): Node {
  if (!(key! in from)) return from;
  const out = { ...from };
  const child = out[key!];
  if (!rest.length) delete out[key!];
  else if (isNode(child)) {
    const left = drop(child, rest);
    if (Object.keys(left).length) out[key!] = left;
    else delete out[key!];
  }
  return out;
}

/** The sections without their look fields: what may still be uploaded while a choice is pending. */
export const stripLook = (sections: Partial<Settings>): Partial<Settings> =>
  PATHS.reduce((out, path) => drop(out, path), sections as Node) as Partial<Settings>;

/** A stable text of any value: keys sorted, undefined left out. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (!isNode(value)) return JSON.stringify(value) ?? 'null';
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
}

/** Every widget of a stored list as it means: by id, missing ones at their default place, traits cleaned. */
export function placesOf(list: unknown, small: boolean, pinned: readonly string[]): Map<WidgetId, GridItem> {
  const stored = (Array.isArray(list) ? list : []) as GridItem[];
  const cols = small ? SMALL_COLS : BIG_COLS;
  const on = new Set<string>([...CORE_WIDGET_IDS, ...pinned.filter(isOptional)]);
  return new Map(
    WIDGET_IDS.filter((i) => on.has(i)).map((i) => {
      const g = stored.find((s) => s?.i === i) ?? { i, ...WIDGETS[i][small ? 'small' : 'big'] };
      return [i, { i, x: g.x, y: g.y, w: Math.min(g.w, cols), h: g.h, ...traitsOf(g) }];
    }),
  );
}

const sortedSet = (list: unknown) => [...new Set(Array.isArray(list) ? (list as string[]) : [])].sort();

function canonical(look: Look) {
  const full = withLook(defaultSettings, look);
  const raw = full.layout as LayoutSettings;
  const layout = isNewerVersion(raw.v) ? raw : migrateLayout(raw);
  const pinned = sortedSet(layout.pinned).filter(isOptional);
  const { background } = full;
  const collection = background.unsplashCollectionId.trim();
  return {
    wide: placesOf(layout.items, false, pinned),
    narrow: placesOf(layout.small, true, pinned),
    pinned,
    off: sortedSet(layout.off),
    clock: { ...full.clock, color: full.clock.color.toLowerCase() },
    shown: {
      Weather: full.weather.show,
      'Quick links': full.widgets.showLinks,
      'Main focus': full.widgets.showFocus,
      Quote: full.widgets.showQuotes,
      Greeting: full.general.showGreeting,
      Tasks: full.general.showTodo,
      History: full.general.showHistory,
      Gmail: full.integrations.gmail.show,
      GitHub: full.integrations.github.show,
      'Top tracks': full.integrations.spotify.showTopTracks,
    },
    wallpaper:
      background.source === 'unsplash' ? `Unsplash${collection ? ` (${collection})` : ''}` : 'Your own picture',
  };
}

function key(look: Look): string {
  const c = canonical(look);
  return stable({ ...c, wide: [...c.wide.values()], narrow: [...c.narrow.values()] });
}

export const sameLook = (a: Look, b: Look): boolean => key(a) === key(b);

/** Never touched: there is nothing of the user's in it to lose. */
export const isDefaultLook = (look: Look): boolean => sameLook(look, lookOf(defaultSettings));

export interface Difference {
  label: string;
  /** The value on each side; for lists of widgets, only `a` is set. */
  a: string;
  b?: string;
}

const CLOCK_LABELS: Record<keyof Settings['clock'], string> = {
  color: 'Clock colour',
  style: 'Clock style',
  weight: 'Clock weight',
  size: 'Clock size',
  showDate: 'Date under the clock',
  dateFormat: 'Date format',
  timeFormat: 'Time format',
  showSeconds: 'Seconds',
  leadingZero: 'Leading zero',
};

const say = (v: unknown) => (v === true ? 'On' : v === false ? 'Off' : String(v));
const names = (list: readonly string[]) => list.map((i) => WIDGETS[i as WidgetId]?.label ?? i).join(', ');

/** What a person would see differ between two looks, in words. */
export function lookDifferences(first: Look, second: Look): Difference[] {
  const a = canonical(first);
  const b = canonical(second);
  const out: Difference[] = [];
  const ids = [...a.wide.keys()].filter((i) => b.wide.has(i));
  const changed = (what: (g: GridItem) => unknown) =>
    ids.filter((i) => stable(what(a.wide.get(i)!)) !== stable(what(b.wide.get(i)!)));
  const moved = changed(({ x, y, w, h }) => [x, y, w, h]);
  if (moved.length) out.push({ label: 'Moved or resized', a: names(moved) });
  const styled = changed(({ x: _x, y: _y, w: _w, h: _h, ...traits }) => traits);
  if (styled.length) out.push({ label: 'Styled differently', a: names(styled) });
  const narrowIds = [...a.narrow.keys()].filter((i) => b.narrow.has(i));
  if (narrowIds.some((i) => stable(a.narrow.get(i)) !== stable(b.narrow.get(i)))) {
    out.push({ label: 'Narrow window arrangement', a: 'Different' });
  }
  for (const [list, label] of [
    ['pinned', 'Added to the grid'],
    ['off', 'Hidden widgets'],
  ] as const) {
    if (stable(a[list]) !== stable(b[list])) {
      out.push({ label, a: names(a[list]) || 'None', b: names(b[list]) || 'None' });
    }
  }
  for (const k of Object.keys(a.shown) as (keyof typeof a.shown)[]) {
    if (a.shown[k] !== b.shown[k]) out.push({ label: k, a: say(a.shown[k]), b: say(b.shown[k]) });
  }
  for (const k of Object.keys(CLOCK_LABELS) as (keyof Settings['clock'])[]) {
    if (a.clock[k] !== b.clock[k]) out.push({ label: CLOCK_LABELS[k], a: say(a.clock[k]), b: say(b.clock[k]) });
  }
  if (a.wallpaper !== b.wallpaper) out.push({ label: 'Wallpaper', a: a.wallpaper, b: b.wallpaper });
  return out;
}
