import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../lib/chrome-tabs', () => ({
  closeActiveTab: vi.fn(),
  duplicateActiveTab: vi.fn(),
  openNewTab: vi.fn(),
  openUrlInNewTab: vi.fn(),
  searchOpenTabs: vi.fn(),
  togglePinActiveTab: vi.fn(),
}));
vi.mock('../../lib/search-suggest', () => ({ searchTerms: vi.fn() }));
vi.mock('../../lib/history-permission', () => ({
  hasHistoryApi: () => true,
  hasHistoryPermission: vi.fn(),
  searchHistory: vi.fn(),
}));
vi.mock('../../lib/chrome-runtime', () => ({ hasChromeApi: true }));

import { openNewTab, openUrlInNewTab, searchOpenTabs } from '../../lib/chrome-tabs';
import { searchTerms } from '../../lib/search-suggest';
import { hasHistoryPermission, searchHistory } from '../../lib/history-permission';
import { commandSuggestions, fetchSuggestions } from './suggestions';

beforeEach(() => vi.clearAllMocks());

describe('commandSuggestions', () => {
  const setOpen = vi.fn();

  it('lists every command for a bare ">"', () => {
    expect(commandSuggestions('', 'google', setOpen).map((s) => s.text)).toEqual([
      'New Tab',
      'Close Tab',
      'Reload Page',
      'Duplicate Tab',
      'Pin / Unpin Tab',
    ]);
  });

  it('matches a keyword prefix or part of the label', () => {
    expect(commandSuggestions('dup', 'google', setOpen).map((s) => s.text)).toEqual(['Duplicate Tab']);
    expect(commandSuggestions('unpin', 'google', setOpen).map((s) => s.text)).toEqual(['Pin / Unpin Tab']);
  });

  it('runs a command and closes the overlay', async () => {
    const [newTab] = commandSuggestions('new', 'google', setOpen);
    await newTab!.action!();
    expect(openNewTab).toHaveBeenCalled();
    expect(setOpen).toHaveBeenCalledWith(false);
  });

  it('offers to open unmatched text in a new tab, as an address or a search', () => {
    const [asUrl] = commandSuggestions('example.com', 'google', setOpen);
    expect(asUrl!.subtext).toBe('Open URL in new tab');
    void asUrl!.action!();
    expect(openUrlInNewTab).toHaveBeenCalledWith('https://example.com/');

    const [asSearch] = commandSuggestions('zzz qqq', 'bing', setOpen);
    expect(asSearch!.subtext).toBe('Search in new tab · Bing');
  });
});

describe('fetchSuggestions', () => {
  beforeEach(() => {
    vi.mocked(searchOpenTabs).mockResolvedValue([
      { title: 'Open', url: 'https://a.test/', tabId: 1, windowId: 1 },
    ] as never);
    vi.mocked(searchTerms).mockResolvedValue(['term']);
    vi.mocked(searchHistory).mockResolvedValue([
      { url: 'https://a.test/', title: 'Already open' },
      { url: 'https://b.test/', title: '' },
    ] as never);
  });

  it('puts tabs first, skips history already open in a tab, then search terms', async () => {
    vi.mocked(hasHistoryPermission).mockResolvedValue(true);
    const found = await fetchSuggestions('a', true);
    expect(found.map((s) => [s.kind, s.text])).toEqual([
      ['tab', 'Open'],
      ['history', 'https://b.test/'],
      ['search', 'term'],
    ]);
  });

  it('leaves history out when it is off or not granted', async () => {
    vi.mocked(hasHistoryPermission).mockResolvedValue(false);
    expect((await fetchSuggestions('a', true)).some((s) => s.kind === 'history')).toBe(false);
    vi.mocked(hasHistoryPermission).mockResolvedValue(true);
    expect((await fetchSuggestions('a', false)).some((s) => s.kind === 'history')).toBe(false);
  });
});
