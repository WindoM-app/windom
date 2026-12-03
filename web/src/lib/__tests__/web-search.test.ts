import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSearchTerms, matchTabs } from '../web-search';

function mockFetch(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ json: () => Promise.resolve(body) });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchSearchTerms', () => {
  it('asks DuckDuckGo with the query encoded and a 2 s timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetchMock = mockFetch([]);

    await fetchSearchTerms('a b&c');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://duckduckgo.com/ac/?q=a%20b%26c&type=list');
    expect(timeout).toHaveBeenCalledWith(2000);
    expect(fetchMock.mock.calls[0][1].signal).toBe(timeout.mock.results[0].value);
  });

  it('reads the list format, keeping only strings, at most five', async () => {
    mockFetch(['q', ['a', 1, 'b', null, 'c', 'd', 'e', 'f']]);
    expect(await fetchSearchTerms('q')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('reads the phrase format, dropping empty phrases, at most five', async () => {
    mockFetch([
      { phrase: 'one' },
      { phrase: '' },
      { phrase: 'two' },
      { phrase: 'three' },
      { phrase: 'four' },
      { phrase: 'five' },
      { phrase: 'six' },
    ]);
    expect(await fetchSearchTerms('q')).toEqual(['one', 'two', 'three', 'four', 'five']);
  });

  it('returns nothing for an array whose first entry has no string phrase', async () => {
    mockFetch([{ phrase: 3 }, { phrase: 'x' }]);
    expect(await fetchSearchTerms('q')).toEqual([]);
  });

  it('returns nothing for an empty array or a non-array body', async () => {
    mockFetch([]);
    expect(await fetchSearchTerms('q')).toEqual([]);
    mockFetch({ 1: ['a'], phrase: 'x' });
    expect(await fetchSearchTerms('q')).toEqual([]);
  });

  it('returns nothing when the second entry is not a list', async () => {
    mockFetch(['q', 'not-a-list']);
    expect(await fetchSearchTerms('q')).toEqual([]);
  });

  it('returns nothing when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await fetchSearchTerms('q')).toEqual([]);
  });
});

const tab = (t: Partial<chrome.tabs.Tab>) => t as chrome.tabs.Tab;

describe('matchTabs', () => {
  it('matches url or title case-insensitively and maps the fields', () => {
    const tabs = [
      tab({ id: 1, windowId: 9, title: 'Example Docs', url: 'https://example.com/a', favIconUrl: 'https://f/1' }),
      tab({ id: 2, windowId: 9, title: 'Other', url: 'https://EXAMPLE.org/' }),
      tab({ id: 3, windowId: 9, title: 'Nothing', url: 'https://none.test/' }),
    ];
    expect(matchTabs(tabs, 'ExAmple')).toEqual([
      { tabId: 1, windowId: 9, title: 'Example Docs', url: 'https://example.com/a', favicon: 'https://f/1' },
      { tabId: 2, windowId: 9, title: 'Other', url: 'https://EXAMPLE.org/', favicon: undefined },
    ]);
  });

  it('matches by title alone when the tab has no url', () => {
    expect(matchTabs([tab({ id: 1, title: 'Hello world' })], 'WORLD')).toEqual([
      { tabId: 1, windowId: undefined, title: 'Hello world', url: undefined, favicon: undefined },
    ]);
  });

  it('matches by url alone when the tab has no title, using the url as title', () => {
    expect(matchTabs([tab({ id: 1, url: 'https://x.test/foo', favIconUrl: '' })], 'foo')).toEqual([
      { tabId: 1, windowId: undefined, title: 'https://x.test/foo', url: 'https://x.test/foo', favicon: undefined },
    ]);
  });

  it('falls back to an empty title when url and title are blank', () => {
    expect(matchTabs([tab({ id: 1, title: '', url: '' })], '')).toEqual([
      { tabId: 1, windowId: undefined, title: '', url: '', favicon: undefined },
    ]);
  });

  it('never matches a tab with neither url nor title', () => {
    expect(matchTabs([tab({ id: 1 })], '')).toEqual([]);
  });

  it('skips chrome:// and chrome-extension:// pages even when they match', () => {
    const tabs = [
      tab({ id: 1, title: 'settings', url: 'chrome://settings' }),
      tab({ id: 2, title: 'settings', url: 'chrome-extension://abc/settings.html' }),
      tab({ id: 3, title: 'settings', url: 'https://x.test/chrome://' }),
    ];
    expect(matchTabs(tabs, 'settings').map((m) => m.tabId)).toEqual([3]);
  });

  it('returns at most three matches, in order', () => {
    const tabs = [1, 2, 3, 4, 5].map((id) => tab({ id, title: `match ${id}`, url: `https://${id}.test` }));
    expect(matchTabs(tabs, 'match').map((m) => m.tabId)).toEqual([1, 2, 3]);
  });
});
