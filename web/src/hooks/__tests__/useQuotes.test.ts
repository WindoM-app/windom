import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { Quote } from '../../types/quotes';
import { hashCode } from '../../utils/hash';

let showQuotes = true;
vi.mock('../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { widgets: { showQuotes } } }),
}));

import { useQuotes } from '../useQuotes';

const FADE = 300;
const FALLBACK_TEXTS = [
  'The only way to do great work is to love what you do.',
  'Innovation distinguishes between a leader and a follower.',
  'The future belongs to those who believe in the beauty of their dreams.',
  'Success is not final, failure is not fatal: it is the courage to continue that counts.',
  "Believe you can and you're halfway there.",
];

const quotes: Quote[] = Array.from({ length: 7 }, (_, i) => ({ text: `q${i}`, author: `a${i}`, category: 'c' }));

let store: Record<string, unknown>;
const sync = chrome.storage.sync as unknown as {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
};
const fetchMock = vi.fn<(url: string) => Promise<Response>>();

function dailyIndex(date: Date, length: number) {
  return Math.abs(hashCode(date.toDateString())) % length;
}

const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0, 0));
  showQuotes = true;
  store = {};
  sync.get.mockImplementation(async (keys: string[]) => {
    const out: Record<string, unknown> = {};
    for (const k of keys) if (k in store) out[k] = store[k];
    return out;
  });
  sync.set.mockImplementation(async (items: Record<string, unknown>) => {
    Object.assign(store, items);
  });
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => quotes } as Response);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useQuotes', () => {
  it('does nothing while quotes are off', async () => {
    showQuotes = false;
    const { result } = renderHook(() => useQuotes());
    await flush(24 * 3600 * 1000);
    expect(result.current.quote).toBeNull();
    expect(result.current.fading).toBe(false);
    expect(result.current.enabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('picks the date-seeded quote, saves it for the day and fades it in', async () => {
    const { result } = renderHook(() => useQuotes());
    expect(result.current.enabled).toBe(true);
    await flush();
    expect(fetchMock).toHaveBeenCalledWith('/data/quotes.json');
    expect(result.current.fading).toBe(true);
    expect(result.current.quote).toBeNull();
    await flush(FADE - 1);
    expect(result.current.quote).toBeNull();
    await flush(1);
    const expected = quotes[dailyIndex(new Date(), quotes.length)];
    expect(result.current.quote).toEqual(expected);
    expect(result.current.fading).toBe(false);
    expect(store.dailyQuote).toEqual({ date: new Date().toDateString(), quote: expected });
  });

  it("uses today's saved quote without saving again", async () => {
    const saved = { text: 'saved', author: 's', category: 'c' };
    store.dailyQuote = { date: new Date().toDateString(), quote: saved };
    const { result } = renderHook(() => useQuotes());
    await flush(FADE);
    expect(result.current.quote).toEqual(saved);
    expect(sync.set).not.toHaveBeenCalled();
  });

  it('replaces a saved quote from another day', async () => {
    store.dailyQuote = { date: 'Mon Jan 01 2001', quote: { text: 'old', author: 'o', category: 'c' } };
    const { result } = renderHook(() => useQuotes());
    await flush(FADE);
    expect(result.current.quote).toEqual(quotes[dailyIndex(new Date(), quotes.length)]);
    expect((store.dailyQuote as { date: string }).date).toBe(new Date().toDateString());
  });

  it.each([
    ['the file is missing', () => Promise.resolve({ ok: false, status: 404, json: async () => quotes } as Response)],
    ['the request throws', () => Promise.reject(new Error('offline'))],
  ])('falls back to the built-in quotes when %s', async (_label, impl) => {
    fetchMock.mockImplementation(impl);
    const { result } = renderHook(() => useQuotes());
    await flush(FADE);
    expect(result.current.quote?.text).toBe(FALLBACK_TEXTS[dailyIndex(new Date(), FALLBACK_TEXTS.length)]);
  });

  it('refresh shows another quote from the loaded list without saving it', async () => {
    const { result } = renderHook(() => useQuotes());
    await flush(FADE);
    const daily = result.current.quote!;
    const others = quotes.filter((q) => q.text !== daily.text);
    sync.set.mockClear();
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.fading).toBe(true);
    await flush(FADE);
    expect(result.current.quote).toEqual(others[others.length - 1]);
    expect(result.current.fading).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sync.set).not.toHaveBeenCalled();

    vi.spyOn(Math, 'random').mockReturnValue(0);
    await act(async () => {
      await result.current.refresh();
    });
    await flush(FADE);
    expect(result.current.quote).toEqual(quotes.filter((q) => q.text !== others[others.length - 1].text)[0]);
  });

  it('refresh does nothing when the only quote is already shown', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => [quotes[0]] } as Response);
    const { result } = renderHook(() => useQuotes());
    await flush(FADE);
    expect(result.current.quote).toEqual(quotes[0]);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.fading).toBe(false);
  });

  it('refresh before any quote is shown can pick any quote', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => [quotes[0]] } as Response);
    showQuotes = false;
    const { result } = renderHook(() => useQuotes());
    await act(async () => {
      await result.current.refresh();
    });
    await flush(FADE);
    expect(result.current.quote).toEqual(quotes[0]);
  });

  it('rotates the quote at midnight', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 59, 0));
    const { result } = renderHook(() => useQuotes());
    await flush(FADE);
    const today = result.current.quote;
    expect(sync.get).toHaveBeenCalledTimes(1);
    await flush(1000 - FADE - 1);
    expect(sync.get).toHaveBeenCalledTimes(1);
    await flush(1);
    await flush(FADE);
    expect(sync.get).toHaveBeenCalledTimes(2);
    const tomorrow = new Date(2026, 2, 11);
    expect((store.dailyQuote as { date: string }).date).toBe(tomorrow.toDateString());
    expect(result.current.quote).toEqual(quotes[dailyIndex(tomorrow, quotes.length)]);
    expect(today).toEqual(quotes[dailyIndex(new Date(2026, 2, 10), quotes.length)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cancels the midnight rotation on unmount', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 0, 0));
    const { unmount } = renderHook(() => useQuotes());
    await flush(FADE);
    unmount();
    await flush(120_000);
    expect(sync.get).toHaveBeenCalledTimes(1);
  });

  it('the built-in quotes are the five known ones, each picked on some day', async () => {
    const FALLBACK: Quote[] = [
      { text: FALLBACK_TEXTS[0], author: 'Steve Jobs', category: 'motivation' },
      { text: FALLBACK_TEXTS[1], author: 'Steve Jobs', category: 'innovation' },
      { text: FALLBACK_TEXTS[2], author: 'Eleanor Roosevelt', category: 'motivation' },
      { text: FALLBACK_TEXTS[3], author: 'Winston Churchill', category: 'perseverance' },
      { text: FALLBACK_TEXTS[4], author: 'Theodore Roosevelt', category: 'motivation' },
    ];
    fetchMock.mockRejectedValue(new Error('offline'));
    const seen = new Set<number>();
    for (let d = 1; seen.size < FALLBACK.length && d < 400; d++) {
      const day = new Date(2026, 0, d, 12);
      const index = dailyIndex(day, FALLBACK.length);
      if (seen.has(index)) continue;
      seen.add(index);
      vi.setSystemTime(day);
      const { result, unmount } = renderHook(() => useQuotes());
      await flush(FADE);
      expect(result.current.quote).toEqual(FALLBACK[index]);
      unmount();
    }
    expect(seen.size).toBe(FALLBACK.length);
  });

  it('loads a quote and schedules the midnight rotation when quotes are switched on', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 0, 0));
    showQuotes = false;
    const { result, rerender } = renderHook(() => useQuotes());
    await flush(FADE);
    expect(result.current.quote).toBeNull();
    showQuotes = true;
    rerender();
    await flush(FADE);
    expect(result.current.quote).not.toBeNull();
    expect(result.current.enabled).toBe(true);
    expect(sync.get).toHaveBeenCalledTimes(1);
    await flush(60_000);
    expect(sync.get).toHaveBeenCalledTimes(2);
  });
});
