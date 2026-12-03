import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

interface Finance {
  watchlistTickers: string[];
  cryptoWatchlist: string[];
  showStocks: boolean;
  showCrypto: boolean;
  connected: boolean;
}
let finance: Finance;
vi.mock('../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { integrations: { finance } } }),
}));

let pollCallback: (() => void) | null = null;
const pollMs = vi.fn();
const stopPoll = vi.fn();
vi.mock('../../lib/visible-interval', () => ({
  startVisibleInterval: (cb: () => void, ms: number) => {
    pollCallback = cb;
    pollMs(ms);
    return stopPoll;
  },
}));

import { useFinance } from '../useFinance';

const NOW = 1_700_000_000_000;
const CACHE_KEY = 'windom_finance_cache';
const TTL = 300_000;

let store: Record<string, unknown>;
const local = chrome.storage.local as unknown as {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
};

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const res = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body }) as Response;

const V7 = (symbols: string) =>
  `https://query1.finance.yahoo.com/v7/finance/quote?lang=en-US&region=US&corsDomain=finance.yahoo.com&symbols=${symbols}`;
const CHART = (t: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${t}?interval=1d&range=2d`;
const GECKO = (ids: string) =>
  `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  finance = { watchlistTickers: [], cryptoWatchlist: [], showStocks: false, showCrypto: false, connected: false };
  store = {};
  local.get.mockImplementation(async (keys: string[]) => {
    const out: Record<string, unknown> = {};
    for (const k of keys) if (k in store) out[k] = store[k];
    return out;
  });
  local.set.mockImplementation(async (items: Record<string, unknown>) => {
    Object.assign(store, items);
  });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  pollCallback = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useFinance - disabled', () => {
  it.each([
    ['nothing shown', {}],
    ['stocks shown, no tickers', { showStocks: true, cryptoWatchlist: ['bitcoin'] }],
    ['crypto shown, no coins', { showCrypto: true, watchlistTickers: ['AAPL'] }],
  ])('%s: fetches nothing', async (_label, patch) => {
    finance = { ...finance, ...patch };
    const { result } = renderHook(() => useFinance());
    await act(async () => {});
    expect(result.current).toEqual({ stocks: [], crypto: [], loading: false, error: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(local.get).not.toHaveBeenCalled();
    expect(pollMs).not.toHaveBeenCalled();
  });

  it('clears the lists when it becomes disabled', async () => {
    finance = { ...finance, showStocks: true, watchlistTickers: ['AAPL'] };
    fetchMock.mockResolvedValue(res({ quoteResponse: { result: [{ symbol: 'aapl', regularMarketPrice: 10 }] } }));
    const { result, rerender } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    finance = { ...finance, showStocks: false };
    rerender();
    await waitFor(() => expect(result.current.stocks).toEqual([]));
    expect(stopPoll).toHaveBeenCalled();
  });
});

describe('useFinance - stocks', () => {
  beforeEach(() => {
    finance = { ...finance, showStocks: true, watchlistTickers: ['aapl', '^GSPC', 'BRK.B', 'ZERO', 'NONE'] };
  });

  it('reads Yahoo v7, keeps only priced quotes and caches the result', async () => {
    fetchMock.mockResolvedValue(
      res({
        quoteResponse: {
          result: [
            { symbol: 'aapl', regularMarketPrice: 190.5, regularMarketChange: 1.5, regularMarketChangePercent: 0.8 },
            { symbol: '^GSPC', regularMarketPrice: 5000 },
            { symbol: 'ZERO', regularMarketPrice: 0 },
            { symbol: 'NEG', regularMarketPrice: -1 },
            { symbol: 'NONE' },
            { symbol: 'STR', regularMarketPrice: '12' },
          ],
        },
      }),
    );
    const { result } = renderHook(() => useFinance());
    expect(result.current).toEqual({ stocks: [], crypto: [], loading: false, error: null });
    await waitFor(() => expect(result.current.stocks).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(V7('aapl,%5EGSPC,BRK.B,ZERO,NONE'), { priority: 'low' });
    const stocks = [
      { symbol: 'AAPL', price: 190.5, change: 1.5, changePercent: 0.8 },
      { symbol: '^GSPC', price: 5000, change: 0, changePercent: 0 },
    ];
    expect(result.current).toEqual({ stocks, crypto: [], loading: false, error: null });
    expect(store[CACHE_KEY]).toEqual({ stocks, crypto: [], timestamp: NOW });
    expect(pollMs).toHaveBeenCalledWith(300_000);
  });

  it('shows loading while the request is in flight', async () => {
    let release!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise((r) => (release = r)));
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.loading).toBe(true));
    await act(async () => release(res({ quoteResponse: { result: [{ symbol: 'A', regularMarketPrice: 1 }] } })));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  function chartsFallback(v7: Response | Error) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/v7/')) {
        if (v7 instanceof Error) throw v7;
        return v7;
      }
      if (url === CHART('aapl'))
        return res({
          chart: { result: [{ meta: { regularMarketPrice: 110, chartPreviousClose: 100 } }] },
        });
      if (url === CHART('%5EGSPC'))
        return res({
          chart: {
            result: [{ meta: { regularMarketPrice: 50, chartPreviousClose: 40, regularMarketChangePercent: 7 } }],
          },
        });
      if (url === CHART('BRK.B')) return res({ chart: { result: [{ meta: { regularMarketPrice: 20 } }] } });
      if (url === CHART('ZERO'))
        return res({ chart: { result: [{ meta: { regularMarketPrice: 5, chartPreviousClose: 0 } }] } });
      if (url === CHART('NONE')) return res({ chart: { result: [{ meta: {} }] } });
      throw new Error(`unexpected ${url}`);
    });
  }
  const fromCharts = [
    { symbol: 'AAPL', price: 110, change: 10, changePercent: 10 },
    { symbol: '^GSPC', price: 50, change: 10, changePercent: 7 },
    { symbol: 'BRK.B', price: 20, change: 0, changePercent: 0 },
    { symbol: 'ZERO', price: 5, change: 5, changePercent: 0 },
  ];

  it.each([
    ['v7 is not ok', res({}, false, 401)],
    ['v7 throws', new Error('network')],
    ['v7 returns no result', res({ quoteResponse: { result: [] } })],
    ['v7 returns no quoteResponse', res({})],
    ['v7 has no priced quote', res({ quoteResponse: { result: [{ symbol: 'X', regularMarketPrice: 0 }] } })],
  ])('falls back to the chart API when %s', async (_label, v7) => {
    chartsFallback(v7);
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toEqual(fromCharts));
    expect(result.current.error).toBeNull();
    for (const t of ['aapl', '%5EGSPC', 'BRK.B', 'ZERO', 'NONE']) {
      expect(fetchMock).toHaveBeenCalledWith(CHART(t), { priority: 'low' });
    }
  });

  it('drops chart symbols whose request fails, is not ok or has no chart', async () => {
    finance = { ...finance, watchlistTickers: ['OK', 'BAD', 'THROW', 'EMPTY'] };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/v7/')) return res({}, false, 500);
      if (url === CHART('OK')) return res({ chart: { result: [{ meta: { regularMarketPrice: 1 } }] } });
      if (url === CHART('BAD')) return res({ chart: { result: [{ meta: { regularMarketPrice: 1 } }] } }, false);
      if (url === CHART('EMPTY')) return res({});
      throw new Error('boom');
    });
    const { result } = renderHook(() => useFinance());
    await waitFor(() =>
      expect(result.current.stocks).toEqual([{ symbol: 'OK', price: 1, change: 0, changePercent: 0 }]),
    );
  });
});

describe('useFinance - crypto', () => {
  beforeEach(() => {
    finance = { ...finance, showCrypto: true, cryptoWatchlist: ['bitcoin', 'avalanche-2', 'shibainu', 'missing'] };
  });

  it('reads CoinGecko, maps symbols and skips coins it did not price', async () => {
    fetchMock.mockResolvedValue(
      res({
        bitcoin: { usd: 60000, usd_24h_change: 2.5 },
        'avalanche-2': { usd: 30, usd_24h_change: -1 },
        shibainu: { usd: 0.01, usd_24h_change: 0 },
      }),
    );
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.crypto).toHaveLength(3));
    expect(fetchMock).toHaveBeenCalledWith(GECKO('bitcoin,avalanche-2,shibainu,missing'), { priority: 'low' });
    expect(result.current.crypto).toEqual([
      { id: 'bitcoin', symbol: 'BTC', price: 60000, change24h: 2.5 },
      { id: 'avalanche-2', symbol: 'AVAX', price: 30, change24h: -1 },
      { id: 'shibainu', symbol: 'SHIB', price: 0.01, change24h: 0 },
    ]);
    expect(result.current.stocks).toEqual([]);
  });

  it.each([
    ['ethereum', 'ETH'],
    ['solana', 'SOL'],
    ['cardano', 'ADA'],
    ['ripple', 'XRP'],
    ['dogecoin', 'DOGE'],
    ['polkadot', 'DOT'],
    ['chainlink', 'LINK'],
    ['matic-network', 'MATIC'],
  ])('%s is shown as %s', async (id, symbol) => {
    finance = { ...finance, cryptoWatchlist: [id] };
    fetchMock.mockResolvedValue(res({ [id]: { usd: 1, usd_24h_change: 0 } }));
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.crypto[0]?.symbol).toBe(symbol));
  });

  it('reports a CoinGecko error and stops loading', async () => {
    fetchMock.mockResolvedValue(res({}, false, 429));
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.error).toBe('CoinGecko 429'));
    expect(result.current.loading).toBe(false);
    expect(store[CACHE_KEY]).toBeUndefined();
  });

  it('reports "Fetch failed" for a non-Error rejection', async () => {
    fetchMock.mockRejectedValue('nope');
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.error).toBe('Fetch failed'));
  });

  it('clears an earlier error on the next fetch', async () => {
    fetchMock.mockResolvedValueOnce(res({}, false, 500));
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.error).toBe('CoinGecko 500'));
    let release!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise((r) => (release = r)));
    act(() => pollCallback?.());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.loading).toBe(true);
    await act(async () => release(res({ bitcoin: { usd: 1, usd_24h_change: 0 } })));
  });
});

describe('useFinance - both lists, cache and polling', () => {
  beforeEach(() => {
    finance = {
      ...finance,
      showStocks: true,
      showCrypto: true,
      watchlistTickers: ['AAPL'],
      cryptoWatchlist: ['bitcoin'],
    };
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('coingecko')
        ? res({ bitcoin: { usd: 2, usd_24h_change: 1 } })
        : res({ quoteResponse: { result: [{ symbol: 'AAPL', regularMarketPrice: 3 }] } }),
    );
  });

  const cache = (age: number) => ({
    stocks: [{ symbol: 'CACHED', price: 1, change: 0, changePercent: 0 }],
    crypto: [{ id: 'c', symbol: 'C', price: 1, change24h: 0 }],
    timestamp: NOW - age,
  });

  it('ignores a fresh cache on mount, because the watchlist is new', async () => {
    store[CACHE_KEY] = cache(0);
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks[0]?.symbol).toBe('AAPL'));
    expect(result.current.crypto[0]?.symbol).toBe('BTC');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses a fresh cache when only the display switches change', async () => {
    const { result, rerender } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    store[CACHE_KEY] = cache(TTL - 1);
    fetchMock.mockClear();
    finance = { ...finance, showCrypto: false };
    rerender();
    await waitFor(() => expect(result.current.stocks[0]?.symbol).toBe('CACHED'));
    expect(result.current.crypto[0]?.symbol).toBe('C');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });

  it('refetches when the cache is exactly TTL old', async () => {
    const { result, rerender } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    store[CACHE_KEY] = cache(TTL);
    fetchMock.mockClear();
    finance = { ...finance, showCrypto: false };
    rerender();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toContain('/v7/');
    await waitFor(() => expect(result.current.crypto).toEqual([]));
    expect(result.current.stocks[0]?.symbol).toBe('AAPL');
  });

  it.each([
    ['stocks', { watchlistTickers: [] }, 'coingecko'],
    ['crypto', { cryptoWatchlist: [] }, '/v7/'],
  ])('does not fetch %s when that list is shown but empty', async (_label, patch, only) => {
    finance = { ...finance, ...patch };
    renderHook(() => useFinance());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(only);
  });

  it('only fetches stocks when crypto is hidden', async () => {
    finance = { ...finance, showCrypto: false };
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.crypto).toEqual([]);
  });

  it('only fetches crypto when stocks are hidden', async () => {
    finance = { ...finance, showStocks: false };
    const { result } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.crypto).toHaveLength(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.stocks).toEqual([]);
  });

  it('refetches on a watchlist change even with a fresh cache', async () => {
    const { result, rerender } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    store[CACHE_KEY] = cache(0);
    fetchMock.mockClear();
    finance = { ...finance, cryptoWatchlist: ['bitcoin', 'ethereum'] };
    rerender();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(GECKO('bitcoin,ethereum'), { priority: 'low' }));
    expect(result.current.stocks[0]?.symbol).not.toBe('CACHED');
  });

  it('refetches on a ticker change even with a fresh cache', async () => {
    const { result, rerender } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    store[CACHE_KEY] = cache(0);
    fetchMock.mockClear();
    finance = { ...finance, watchlistTickers: ['AAPL', 'MSFT'] };
    rerender();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(V7('AAPL,MSFT'), { priority: 'low' }));
  });

  it('polls with a forced fetch that skips a fresh cache, and stops on unmount', async () => {
    const { result, unmount } = renderHook(() => useFinance());
    await waitFor(() => expect(result.current.stocks).toHaveLength(1));
    store[CACHE_KEY] = cache(0);
    fetchMock.mockClear();
    stopPoll.mockClear();
    act(() => pollCallback?.());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect((store[CACHE_KEY] as { stocks: { symbol: string }[] }).stocks[0].symbol).toBe('AAPL'));
    unmount();
    expect(stopPoll).toHaveBeenCalledTimes(1);
  });
});
