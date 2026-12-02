import { useCallback, useMemo } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import { isOptional, type WidgetId } from '../lib/dashboard-grid';
import { SETTINGS_EVENT, SPOTIFY_EVENT } from '../lib/settings-events';
import { hiddenWidgets, isFlagged, type FlaggedWidget, type HiddenReason } from '../lib/widget-visibility';
import { useSpotifyAccess } from './useSpotifyAccess';
import { useSpotifyEmbedItem } from './useSpotifyEmbed';

const FLAG_PATCH: Record<FlaggedWidget, (on: boolean) => ['weather' | 'widgets', Record<string, boolean>]> = {
  weather: (on) => ['weather', { show: on }],
  links: (on) => ['widgets', { showLinks: on }],
  focus: (on) => ['widgets', { showFocus: on }],
  quote: (on) => ['widgets', { showQuotes: on }],
};

/** Where a widget that needs more than a switch is set up. */
const SETUP: Partial<Record<WidgetId, string>> = {
  finance: 'finance',
  history: 'history',
  todo: 'todo',
  calendar: 'calendar',
  gmail: 'gmail',
  github: 'github',
  toptracks: 'spotify',
};

/**
 * The dashboard's hidden widgets, and the two ways to change that: `hide`
 * switches a widget off, `show` switches it on - or, when a switch is not
 * enough, opens where it is set up and reports that it did not appear.
 */
export function useWidgetVisibility() {
  const { settings, update } = useSettings();
  const { source } = useSpotifyAccess();
  const { item } = useSpotifyEmbedItem();
  const off = useMemo(() => settings.layout?.off ?? [], [settings.layout?.off]);

  const hidden = useMemo(
    () => hiddenWidgets({ settings, spotifySource: source, hasEmbedItem: item !== null, off }),
    [settings, source, item, off],
  );

  const hide = useCallback(
    (id: WidgetId) => {
      if (isFlagged(id)) {
        const [section, patch] = FLAG_PATCH[id](false);
        void update(section, patch);
      } else if (!isOptional(id) && !off.includes(id)) {
        void update('layout', { off: [...off, id] });
      }
    },
    [update, off],
  );

  /** True when the widget is now on the grid; false when its setup was opened instead. */
  const show = useCallback(
    (id: WidgetId, reason: HiddenReason): boolean => {
      if (reason === 'off' && isFlagged(id)) {
        const [section, patch] = FLAG_PATCH[id](true);
        void update(section, patch);
        return true;
      }
      if (reason === 'off' && off.includes(id)) {
        void update('layout', { off: off.filter((o) => o !== id) });
        // Back on the grid only if it has something to show.
        return (
          id === 'spotify' ||
          hiddenWidgets({ settings, spotifySource: source, hasEmbedItem: item !== null, off: [] }).get(id) === undefined
        );
      }
      if (reason === 'music') document.dispatchEvent(new CustomEvent(SPOTIFY_EVENT.OPEN_LIBRARY));
      else if (SETUP[id]) document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_APP, { detail: SETUP[id] }));
      return false;
    },
    [update, off, settings, source, item],
  );

  return { hidden, hide, show };
}
