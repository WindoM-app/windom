import type { CSSProperties } from 'react';
import type { WidgetId } from '../dashboard-grid';

/**
 * How a tile looks (#635), the one description every widget shares. Stored on
 * the layout item as `ap`, in compact keys with every default left out, so a
 * tile that was never styled carries nothing and 40 styled ones stay well
 * inside the sync budget. Painted by one stylesheet (styles/globals/22).
 */
export type Surface = 'g' | 't' | 'o' | 'c' | 's';
export type Effect = 'b' | 'n' | 'g' | 'i';

export interface ItemAppearance {
  /** Surface: glass, tinted glass, outline, clear, solid. */
  s?: Surface;
  /** Colour (#rrggbb) for tint, outline and solid, and the glow. */
  c?: string;
  /** Shadow preset, 1..3 (0 is the default and is not stored). */
  sh?: number;
  /** Extra effects, in canonical order: blur, noise grain, gloss, inner glow. */
  e?: Effect[];
  /** Corner radius preset, 0..4 (absent is the card radius). Legacy: `rr` replaces it. */
  r?: number;
  /** Corner radius as a percent of the tile's short side, 0..100; 100 is a pill or circle. */
  rr?: number;
}

export const SURFACES: readonly { id: Surface; label: string }[] = [
  { id: 'g', label: 'Glass' },
  { id: 't', label: 'Tint' },
  { id: 'o', label: 'Outline' },
  { id: 'c', label: 'Clear' },
  { id: 's', label: 'Solid' },
];

export const EFFECTS: readonly { id: Effect; label: string }[] = [
  { id: 'b', label: 'Blur' },
  { id: 'n', label: 'Grain' },
  { id: 'g', label: 'Gloss' },
  { id: 'i', label: 'Glow' },
];

export const MAX_SHADOW = 3;
const MAX_RADIUS = 4;
export const MAX_RR = 100;

/** The legacy presets r 0..4 as the continuous radius rr (percent of the short side). */
const LEGACY_RR = [0, 12, 25, 45, 100] as const;

/** The corner radius a tile paints with (percent of its short side), or undefined for the widget's own. */
export function radiusOf(ap: ItemAppearance | undefined): number | undefined {
  if (!ap) return undefined;
  if (isIntIn(ap.rr, 0, MAX_RR)) return ap.rr;
  return isIntIn(ap.r, 0, MAX_RADIUS) ? LEGACY_RR[ap.r] : undefined;
}

/** The widgets built with glass of their own; the rest have none until someone gives them a surface. */
const GLASS_WIDGETS: ReadonlySet<WidgetId> = new Set([
  'weather',
  'links',
  'spotify',
  'player',
  'search',
  'todo',
  'calendar',
  'history',
  'toptracks',
  'gmail',
  'github',
]);

/** What each widget looks like until someone edits it. */
export const defaultSurface = (id: WidgetId): Surface => (GLASS_WIDGETS.has(id) ? 'g' : 'c');

/** Colours a surface starts from when none was chosen. Never dark: a dark ground is the user's call. */
const DEFAULT_COLOUR: Record<Surface, string> = {
  g: '#ffffff',
  t: '#8ab4f8',
  o: '#ffffff',
  c: '#ffffff',
  s: '#ffffff',
};

/** The colour a surface paints with when `c` is not set (what the editor shows). */
export const defaultColour = (surface: Surface): string => DEFAULT_COLOUR[surface];

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rgb` or `#rrggbb` as lower-case `#rrggbb`; null for anything else. */
export function normaliseHex(value: unknown): string | null {
  if (typeof value !== 'string' || !HEX.test(value)) return null;
  const h = value.slice(1).toLowerCase();
  return `#${h.length === 3 ? [...h].map((d) => d + d).join('') : h}`;
}

const isOneOf = <T extends string>(list: readonly { id: T }[], v: unknown): v is T => list.some((x) => x.id === v);
const isIntIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Relative luminance (WCAG 2) of a `#rrggbb`. */
function luminance(hex: string): number {
  const lin = (n: number) => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const LIGHT_INK = '#ffffff';
const DARK_INK = '#111111';
const DARK_INK_LUMINANCE = luminance(DARK_INK);

/** The ink, white or near-black, that reads better on `colour`; white for anything that is not a colour. */
export function readableOn(colour: string): string {
  const hex = normaliseHex(colour);
  if (!hex) return LIGHT_INK;
  const l = luminance(hex);
  const onLight = 1.05 / (l + 0.05);
  const onDark = (l + 0.05) / (DARK_INK_LUMINANCE + 0.05);
  return onLight >= onDark ? LIGHT_INK : DARK_INK;
}

/**
 * Anything stored as an appearance, as a clean one: unknown keys, bad values
 * and every default dropped, effects de-duplicated in canonical order. The
 * result is undefined when nothing is left, so an untouched tile stores nothing.
 */
export function normaliseAp(raw: unknown, id: WidgetId): ItemAppearance | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const out: ItemAppearance = {};
  if (isOneOf(SURFACES, v.s) && v.s !== defaultSurface(id)) out.s = v.s;
  const c = normaliseHex(v.c);
  if (c) out.c = c;
  if (isIntIn(v.sh, 1, MAX_SHADOW)) out.sh = v.sh;
  if (Array.isArray(v.e)) {
    const e = EFFECTS.map((x) => x.id).filter((x) => (v.e as unknown[]).includes(x));
    if (e.length) out.e = e;
  }
  if (isIntIn(v.rr, 0, MAX_RR)) out.rr = v.rr;
  else if (isIntIn(v.r, 0, MAX_RADIUS)) out.r = v.r;
  return Object.keys(out).length ? out : undefined;
}

/** Presets for box-shadow lists, where `none` is not allowed: the first is an invisible shadow. */
const SHADOWS = [
  '0 0 0 0 transparent',
  '0 2px 6px rgba(0, 0, 0, 0.2), 0 1px 2px rgba(0, 0, 0, 0.14)',
  '0 8px 24px rgba(0, 0, 0, 0.28), 0 2px 6px rgba(0, 0, 0, 0.16)',
  '0 18px 48px rgba(0, 0, 0, 0.4), 0 6px 16px rgba(0, 0, 0, 0.24)',
];

/**
 * The tile's appearance as props: custom properties and the two data
 * attributes the stylesheet keys on. Empty for a tile never styled, so the
 * widget keeps its own look. `data-surface` is the effective surface (the
 * widget's default when only a shadow or an effect was set).
 */
export function apProps(
  ap: ItemAppearance | undefined,
  id: WidgetId,
): { 'data-surface'?: Surface; 'data-fx'?: string; style: CSSProperties } {
  const clean = normaliseAp(ap, id);
  if (!clean) return { style: {} };
  const surface = clean.s ?? defaultSurface(id);
  const colour = clean.c ?? DEFAULT_COLOUR[surface];
  const style: Record<string, string> = { '--ap-c': colour, '--ap-shadow': SHADOWS[clean.sh ?? 0] };
  if (surface === 's') style['--ap-fg'] = readableOn(colour);
  const rr = radiusOf(clean);
  if (rr !== undefined) style['--ap-rr'] = String(rr);
  return {
    'data-surface': surface,
    ...(clean.e ? { 'data-fx': clean.e.join(' ') } : {}),
    style: style as CSSProperties,
  };
}
