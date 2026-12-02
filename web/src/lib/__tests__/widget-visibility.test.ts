import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../types/settings';
import { canRemove, hiddenReason, hiddenWidgets, type VisibilityInputs } from '../widget-visibility';

const inputs = (patch: Partial<VisibilityInputs> = {}): VisibilityInputs => ({
  settings: defaultSettings,
  spotifySource: null,
  hasEmbedItem: false,
  off: [],
  ...patch,
});

describe('widget visibility', () => {
  it('hides finance until it watches something, and the player until there is music', () => {
    const hidden = hiddenWidgets(inputs());
    expect(hidden.get('finance')).toBe('setup');
    expect(hidden.get('player')).toBe('music');
    expect(hidden.has('clock')).toBe(false);
    expect(hidden.has('weather')).toBe(false);

    const finance = { ...defaultSettings.integrations.finance, showStocks: true, watchlistTickers: ['AAPL'] };
    const ready = inputs({
      settings: { ...defaultSettings, integrations: { ...defaultSettings.integrations, finance } },
      hasEmbedItem: true,
    });
    expect(hiddenReason('finance', ready)).toBeNull();
    expect(hiddenReason('player', ready)).toBeNull();
    expect(hiddenReason('player', inputs({ spotifySource: 'device' }))).toBeNull();
  });

  it("follows each widget's own switch", () => {
    const settings = {
      ...defaultSettings,
      weather: { ...defaultSettings.weather, show: false },
      widgets: { ...defaultSettings.widgets, showQuotes: false, showFocus: false, showLinks: false },
    };
    const hidden = hiddenWidgets(inputs({ settings }));
    for (const id of ['weather', 'quote', 'focus', 'links'] as const) expect(hidden.get(id)).toBe('off');
  });

  it('uses layout.off for widgets without a switch', () => {
    expect(hiddenReason('spotify', inputs({ off: ['spotify'] }))).toBe('off');
    expect(hiddenReason('spotify', inputs())).toBeNull();
  });

  it('asks for a connection for sidebar sections that need one', () => {
    expect(hiddenReason('gmail', inputs())).toBe('connect');
    expect(hiddenReason('calendar', inputs())).toBeNull();
    expect(hiddenReason('search', inputs())).toBeNull();
  });

  it('never removes the clock', () => {
    expect(canRemove('clock')).toBe(false);
    expect(canRemove('quote')).toBe(true);
  });
});
