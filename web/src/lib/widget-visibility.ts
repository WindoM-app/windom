/**
 * Which dashboard widgets have nothing to show, and why. Edit mode shows
 * exactly what the page shows: a widget hidden here is off the grid in both,
 * keeps its stored place, and waits in "Add a widget" with its reason.
 */
import type { Settings } from '../types/settings';
import { WIDGET_IDS, isOptional, type WidgetId } from './dashboard-grid';
import { isSidebarSection, sectionShown } from './sidebar-sections';
import type { SpotifySource } from './spotify-source';

/**
 * `off`: switched off - adding it switches it on. `setup`: finance has nothing
 * to watch yet. `music`: the player waits for music to be picked. `connect`: a
 * sidebar section whose account is not connected.
 */
export type HiddenReason = 'off' | 'setup' | 'music' | 'connect';

export const HIDDEN_NOTE: Record<HiddenReason, string> = {
  off: 'Turned off',
  setup: 'Set it up first',
  music: 'Shows once music is picked',
  connect: 'Connect it first',
};

/** Widgets whose own setting switches them on and off. The other core widgets use `layout.off`. */
export const FLAGGED_WIDGETS = ['weather', 'links', 'focus', 'quote'] as const;
export type FlaggedWidget = (typeof FLAGGED_WIDGETS)[number];
export const isFlagged = (id: WidgetId): id is FlaggedWidget => (FLAGGED_WIDGETS as readonly string[]).includes(id);

/** The page keeps one widget it cannot lose: the clock, the anchor of every layout. */
export const canRemove = (id: WidgetId) => id !== 'clock';

/** Whether a flagged widget's own setting has it on. */
export function flagOn(id: FlaggedWidget, settings: Pick<Settings, 'weather' | 'widgets'>): boolean {
  switch (id) {
    case 'weather':
      return settings.weather.show;
    case 'links':
      return settings.widgets.showLinks;
    case 'focus':
      return settings.widgets.showFocus;
    case 'quote':
      return settings.widgets.showQuotes;
  }
}

export interface VisibilityInputs {
  settings: Pick<Settings, 'general' | 'integrations' | 'weather' | 'widgets'>;
  spotifySource: SpotifySource | null;
  /** A Spotify link is saved for the embedded player. */
  hasEmbedItem: boolean;
  /** `layout.off`. */
  off: readonly string[];
}

export function hiddenReason(id: WidgetId, inputs: VisibilityInputs): HiddenReason | null {
  const { settings, spotifySource, hasEmbedItem, off } = inputs;
  if (id === 'clock' || id === 'search') return null;
  if (isFlagged(id)) return flagOn(id, settings) ? null : 'off';
  if (isOptional(id)) {
    if (!isSidebarSection(id) || sectionShown(id, settings, spotifySource)) return null;
    return id === 'history' || id === 'todo' ? 'off' : 'connect';
  }
  if (off.includes(id)) return 'off';
  if (id === 'finance') {
    const f = settings.integrations.finance;
    const watching = (f.showStocks && f.watchlistTickers.length > 0) || (f.showCrypto && f.cryptoWatchlist.length > 0);
    return watching ? null : 'setup';
  }
  if (id === 'player') return spotifySource || hasEmbedItem ? null : 'music';
  return null;
}

/** Every hidden widget and its reason. */
export function hiddenWidgets(inputs: VisibilityInputs): Map<WidgetId, HiddenReason> {
  const hidden = new Map<WidgetId, HiddenReason>();
  for (const id of WIDGET_IDS) {
    const reason = hiddenReason(id, inputs);
    if (reason) hidden.set(id, reason);
  }
  return hidden;
}
