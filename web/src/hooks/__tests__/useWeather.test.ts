import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { WeatherData } from '../../types/weather';

let settings: { weather: { show: boolean; unit: 'F' | 'C'; location: string } };
vi.mock('../../contexts/SettingsContext', () => ({ useSettings: () => ({ settings }) }));

const getLocation = vi.fn();
let permissionListener: (() => void) | null = null;
const unwatchPermission = vi.fn();
vi.mock('../useLocation', () => ({
  useLocation: () => ({ getLocation }),
  watchGeolocationPermission: (cb: () => void) => {
    permissionListener = cb;
    return unwatchPermission;
  },
}));

let pollCallback: (() => Promise<void> | void) | null = null;
const pollMs = vi.fn();
const stopPoll = vi.fn();
vi.mock('../../lib/visible-interval', () => ({
  startVisibleInterval: (cb: () => void, ms: number) => {
    pollCallback = cb;
    pollMs(ms);
    return stopPoll;
  },
}));

import { useWeather } from '../useWeather';

const NOW = 1_700_000_000_000;
const CACHE_EXPIRY = 30 * 60 * 1000;

let store: Record<string, unknown>;
const local = chrome.storage.local as unknown as {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
};

function json(body: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(body) } as Response);
}

const GEO_URL = (name: string) =>
  `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
const FORECAST_URL = (lat: number, lon: number, unit: string) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&temperature_unit=${unit}&timezone=auto`;

type Handler = (url: string, init?: RequestInit) => Promise<Response>;
const fetchMock = vi.fn<Handler>();

function routeFetch(opts: {
  geo?: unknown;
  geoOk?: boolean;
  rev?: unknown;
  revThrows?: boolean;
  weather?: unknown;
  weatherOk?: boolean;
}) {
  fetchMock.mockImplementation((url: string) => {
    if (hostOf(url) === 'geocoding-api.open-meteo.com') return json(opts.geo, opts.geoOk ?? true, 404);
    if (hostOf(url) === 'nominatim.openstreetmap.org') {
      if (opts.revThrows) return Promise.reject(new Error('offline'));
      return json(opts.rev);
    }
    if (hostOf(url) === 'api.open-meteo.com') return json(opts.weather, opts.weatherOk ?? true, 503);
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

/** Requests are routed by exact host, not by URL prefix. */
const hostOf = (url: string): string => new URL(url).hostname;

const paris = { results: [{ latitude: 48.85, longitude: 2.35, name: 'Paris' }] };
const current = (code: number, temp = 21.6, isDay = 1) => ({
  current: { temperature_2m: temp, weather_code: code, is_day: isDay },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  settings = { weather: { show: true, unit: 'C', location: 'Paris' } };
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
  getLocation.mockReset();
  permissionListener = null;
  pollCallback = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function readyState(result: { current: ReturnType<typeof useWeather> }) {
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return result.current as Extract<ReturnType<typeof useWeather>, { status: 'ready' }>;
}

describe('useWeather - typed city', () => {
  it('geocodes the city, fetches the forecast in celsius and caches the record', async () => {
    settings.weather.location = '  New York ';
    routeFetch({ geo: { results: [{ latitude: 40.7, longitude: -74, name: 'New York' }] }, weather: current(0) });
    const { result } = renderHook(() => useWeather());
    expect(result.current).toEqual({ status: 'placeholder', message: 'Weather' });

    const state = await readyState(result);
    expect(fetchMock).toHaveBeenNthCalledWith(1, GEO_URL('New York'), { priority: 'low' });
    expect(fetchMock).toHaveBeenNthCalledWith(2, FORECAST_URL(40.7, -74, 'celsius'), { priority: 'low' });
    const expected: WeatherData = {
      temp: 22,
      condition: 'Clear',
      description: 'Clear sky',
      iconCode: undefined,
      isDay: true,
      city: 'New York',
      unit: 'C',
      timestamp: NOW,
    };
    expect(state).toEqual({ status: 'ready', data: expected, displayTemp: 22 });
    expect(store.weatherCache).toEqual(expected);
    expect(pollMs).toHaveBeenCalledWith(CACHE_EXPIRY);
  });

  it('asks for fahrenheit when the unit is F and reports night', async () => {
    settings.weather.unit = 'F';
    routeFetch({ geo: paris, weather: current(3, 70.4, 0) });
    const { result } = renderHook(() => useWeather());
    const state = await readyState(result);
    expect(fetchMock).toHaveBeenLastCalledWith(FORECAST_URL(48.85, 2.35, 'fahrenheit'), { priority: 'low' });
    expect(state.data.isDay).toBe(false);
    expect(state.data.unit).toBe('F');
    expect(state.displayTemp).toBe(70);
  });

  it('shows loading while the forecast is on its way', async () => {
    fetchMock.mockImplementation((url: string) =>
      hostOf(url) === 'geocoding-api.open-meteo.com' ? json(paris) : new Promise(() => {}),
    );
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(result.current).toEqual({ status: 'loading' }));
  });

  it('shows "City not found" when geocoding has no results', async () => {
    routeFetch({ geo: { results: [] } });
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(result.current).toEqual({ status: 'placeholder', message: 'City not found' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows "City not found" when geocoding returns no results field', async () => {
    routeFetch({ geo: {} });
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(result.current).toEqual({ status: 'placeholder', message: 'City not found' }));
  });

  it('goes to error when geocoding fails and nothing is cached', async () => {
    routeFetch({ geo: {}, geoOk: false });
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(result.current).toEqual({ status: 'error' }));
    expect(console.error).toHaveBeenCalledWith(
      'Error fetching weather:',
      expect.objectContaining({ message: 'Geocoding error: 404' }),
    );
    // A failed first fetch still schedules the periodic refresh.
    expect(pollMs).toHaveBeenCalledWith(CACHE_EXPIRY);
  });

  it('falls back to a stale cache, converted to the current unit, when the forecast fails', async () => {
    store.weatherCache = {
      temp: 50,
      condition: 'Rain',
      description: 'Rain',
      isDay: true,
      city: 'Old',
      unit: 'F',
      timestamp: NOW - CACHE_EXPIRY,
    } satisfies WeatherData;
    routeFetch({ geo: paris, weather: {}, weatherOk: false });
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    const state = await readyState(result);
    expect(state.displayTemp).toBe(10);
    expect(state.data.city).toBe('Old');
    expect((console.error as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual(
      expect.objectContaining({ message: 'Weather error: 503' }),
    );
  });

  it('falls back to a stale cache in the same unit without converting', async () => {
    store.weatherCache = {
      temp: 12,
      condition: 'Rain',
      description: 'Rain',
      isDay: true,
      city: 'Old',
      unit: 'C',
      timestamp: NOW - CACHE_EXPIRY - 1,
    } satisfies WeatherData;
    routeFetch({ geo: paris, weatherOk: false });
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    const state = await readyState(result);
    expect(state.displayTemp).toBe(12);
  });
});

describe('useWeather - cache on mount', () => {
  const cached = (unit: 'F' | 'C', age: number): WeatherData => ({
    temp: 68,
    condition: 'Clear',
    description: 'Clear sky',
    isDay: true,
    city: 'Cached',
    unit,
    timestamp: NOW - age,
  });

  it('shows a fresh cache at once, converted to the current unit', async () => {
    store.weatherCache = cached('F', CACHE_EXPIRY - 1);
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useWeather());
    const state = await readyState(result);
    expect(state.displayTemp).toBe(20);
    expect(state.data.city).toBe('Cached');
  });

  it('shows a fresh cache in the same unit as is', async () => {
    settings.weather.unit = 'F';
    store.weatherCache = cached('F', 0);
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useWeather());
    const state = await readyState(result);
    expect(state.displayTemp).toBe(68);
  });

  it('ignores a cache exactly as old as the expiry', async () => {
    store.weatherCache = cached('C', CACHE_EXPIRY);
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useWeather());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(result.current).toEqual({ status: 'placeholder', message: 'Weather' });
  });
});

describe('useWeather - browser location', () => {
  beforeEach(() => {
    settings.weather.location = '   ';
  });

  it('asks for a city when location is not granted', async () => {
    getLocation.mockResolvedValue(null);
    const { result } = renderHook(() => useWeather());
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'placeholder', message: 'Set your city', needsLocation: true }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ city: 'C', town: 'T', village: 'V', county: 'K' }, 'C'],
    [{ town: 'T', village: 'V', county: 'K' }, 'T'],
    [{ village: 'V', county: 'K' }, 'V'],
    [{ county: 'K' }, 'K'],
    [{}, ''],
    [undefined, ''],
  ])('reverse-geocodes the coordinates (%o -> %s)', async (address, city) => {
    getLocation.mockResolvedValue({ lat: 1.5, lon: -2.25 });
    routeFetch({ rev: { address }, weather: current(61) });
    const { result } = renderHook(() => useWeather());
    const state = await readyState(result);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://nominatim.openstreetmap.org/reverse?lat=1.5&lon=-2.25&format=json',
      {
        headers: { 'Accept-Language': 'en' },
        priority: 'low',
      },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(2, FORECAST_URL(1.5, -2.25, 'celsius'), { priority: 'low' });
    expect(state.data.city).toBe(city);
  });

  it('uses an empty city when reverse geocoding throws', async () => {
    getLocation.mockResolvedValue({ lat: 1, lon: 2 });
    routeFetch({ revThrows: true, weather: current(61) });
    const { result } = renderHook(() => useWeather());
    const state = await readyState(result);
    expect(state.data.city).toBe('');
    expect(state.data.condition).toBe('Rain');
  });

  it('refetches when the geolocation permission changes, and unsubscribes on unmount', async () => {
    getLocation.mockResolvedValue(null);
    const { result, unmount } = renderHook(() => useWeather());
    await waitFor(() => expect(result.current.status).toBe('placeholder'));
    await waitFor(() => expect(getLocation).toHaveBeenCalledTimes(1));
    getLocation.mockResolvedValue({ lat: 3, lon: 4 });
    routeFetch({ rev: { address: { city: 'Granted' } }, weather: current(0) });
    act(() => permissionListener?.());
    const state = await readyState(result);
    expect(state.data.city).toBe('Granted');
    unmount();
    expect(unwatchPermission).toHaveBeenCalled();
  });
});

describe('useWeather - WMO codes', () => {
  it.each([
    [0, 'Clear', 'Clear sky'],
    [1, 'Partly Cloudy', 'Mainly clear'],
    [2, 'Partly Cloudy', 'Partly cloudy'],
    [3, 'Clouds', 'Overcast'],
    [4, 'Clouds', 'Unknown'],
    [44, 'Clouds', 'Unknown'],
    [45, 'Fog', 'Foggy'],
    [46, 'Clouds', 'Unknown'],
    [48, 'Fog', 'Icy fog'],
    [50, 'Clouds', 'Unknown'],
    [51, 'Drizzle', 'Light drizzle'],
    [53, 'Drizzle', 'Drizzle'],
    [55, 'Drizzle', 'Dense drizzle'],
    [56, 'Clouds', 'Unknown'],
    [60, 'Clouds', 'Unknown'],
    [61, 'Rain', 'Light rain'],
    [63, 'Rain', 'Rain'],
    [65, 'Rain', 'Heavy rain'],
    [67, 'Rain', 'Unknown'],
    [68, 'Clouds', 'Unknown'],
    [70, 'Clouds', 'Unknown'],
    [71, 'Snow', 'Light snow'],
    [73, 'Snow', 'Snow'],
    [75, 'Snow', 'Heavy snow'],
    [77, 'Snow', 'Unknown'],
    [78, 'Clouds', 'Unknown'],
    [79, 'Clouds', 'Unknown'],
    [80, 'Rain', 'Rain showers'],
    [82, 'Rain', 'Unknown'],
    [83, 'Clouds', 'Unknown'],
    [84, 'Clouds', 'Unknown'],
    [85, 'Snow', 'Unknown'],
    [86, 'Snow', 'Unknown'],
    [87, 'Clouds', 'Unknown'],
    [94, 'Clouds', 'Unknown'],
    [95, 'Thunderstorm', 'Thunderstorm'],
    [99, 'Thunderstorm', 'Unknown'],
    [100, 'Clouds', 'Unknown'],
  ])('code %i -> %s / %s', async (code, condition, description) => {
    routeFetch({ geo: paris, weather: current(code) });
    const { result } = renderHook(() => useWeather());
    const state = await readyState(result);
    expect(state.data.condition).toBe(condition);
    expect(state.data.description).toBe(description);
  });
});

describe('useWeather - periodic refresh', () => {
  it('refreshes on the interval and keeps the old state when a refresh fails', async () => {
    routeFetch({ geo: paris, weather: current(0, 10) });
    const { result, unmount } = renderHook(() => useWeather());
    await readyState(result);
    await waitFor(() => expect(pollCallback).not.toBeNull());

    routeFetch({ geo: paris, weather: current(0, 15) });
    await act(async () => {
      await pollCallback?.();
    });
    expect((await readyState(result)).displayTemp).toBe(15);

    routeFetch({ geo: paris, weatherOk: false });
    await act(async () => {
      await pollCallback?.();
    });
    expect(console.warn).toHaveBeenCalledWith(
      '[weather] Periodic refresh failed:',
      expect.objectContaining({ message: 'Weather error: 503' }),
    );
    // No error state and no fallback read: the failure is only logged.
    expect(result.current.status).not.toBe('error');
    expect(local.get).toHaveBeenCalledTimes(1);

    unmount();
    expect(stopPoll).toHaveBeenCalled();
  });

  // BUG (useWeather.ts:121 + :182): fetchWeather sets { status: 'loading' } before
  // the forecast request; when a *periodic* refresh then fails, the poll's catch
  // only logs, so the widget stays on 'loading' until a later refresh succeeds,
  // instead of keeping the reading it had.
  it('keeps the last reading when a periodic refresh fails', async () => {
    routeFetch({ geo: paris, weather: current(0, 10) });
    const { result } = renderHook(() => useWeather());
    await readyState(result);
    await waitFor(() => expect(pollCallback).not.toBeNull());
    routeFetch({ geo: paris, weatherOk: false });
    await act(async () => {
      await pollCallback?.();
    });
    expect(result.current.status).toBe('ready');
  });
});

describe('useWeather - a superseded run never writes', () => {
  function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  // Berlin's request is held at one stage; meanwhile the city changes to Paris,
  // which completes. Releasing Berlin afterwards must leave Paris on screen.
  it.each(['geoFetch', 'geoJson', 'weatherFetch', 'weatherJson', 'geoReject', 'weatherFail'])(
    'stale run held at %s',
    async (stage) => {
      const gate = deferred<void>();
      const berlin = { results: [{ latitude: 52.5, longitude: 13.4, name: 'Berlin' }] };
      fetchMock.mockImplementation(async (url: string) => {
        const isBerlin = url.includes('Berlin') || url.includes('latitude=52.5');
        const respond = (body: unknown, ok = true, holdJson = false) =>
          ({
            ok,
            status: ok ? 200 : 500,
            json: async () => {
              if (holdJson) await gate.promise;
              return body;
            },
          }) as Response;
        if (hostOf(url) === 'geocoding-api.open-meteo.com') {
          if (!isBerlin) return respond(paris);
          if (stage === 'geoFetch') await gate.promise;
          if (stage === 'geoReject') {
            await gate.promise;
            throw new Error('late failure');
          }
          return respond(berlin, true, stage === 'geoJson');
        }
        if (!isBerlin) return respond(current(0, 20));
        if (stage === 'weatherFetch') await gate.promise;
        if (stage === 'weatherFail') {
          await gate.promise;
          return respond({}, false);
        }
        return respond(current(0, 5), true, stage === 'weatherJson');
      });

      settings.weather.location = 'Berlin';
      const { result, rerender } = renderHook(() => useWeather());
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      if (stage.startsWith('weather')) await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      settings = { weather: { ...settings.weather, location: 'Paris' } };
      rerender();
      await waitFor(() => expect(result.current.status === 'ready' && result.current.data.city).toBe('Paris'));
      await act(async () => {
        gate.resolve();
        await new Promise((r) => setTimeout(r, 0));
      });
      const state = await readyState(result);
      expect(state.data.city).toBe('Paris');
      expect(state.displayTemp).toBe(20);
      expect((store.weatherCache as WeatherData).city).toBe('Paris');
      expect(console.error).not.toHaveBeenCalled();
    },
  );

  it('a stale run held on the location lookup does not ask for a city', async () => {
    settings.weather.location = '';
    const gate = deferred<null>();
    getLocation.mockReturnValueOnce(gate.promise);
    routeFetch({ geo: paris, weather: current(0, 20) });
    const { result, rerender } = renderHook(() => useWeather());
    await waitFor(() => expect(getLocation).toHaveBeenCalled());
    settings = { weather: { ...settings.weather, location: 'Paris' } };
    rerender();
    await readyState(result);
    await act(async () => {
      gate.resolve(null);
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current.status).toBe('ready');
  });

  it('a stale run held on reverse geocoding does not write', async () => {
    settings.weather.location = '';
    getLocation.mockResolvedValue({ lat: 9, lon: 9 });
    const gate = deferred<void>();
    fetchMock.mockImplementation(async (url: string) => {
      if (hostOf(url) === 'nominatim.openstreetmap.org') {
        await gate.promise;
        return { ok: true, json: async () => ({ address: { city: 'Stale' } }) } as Response;
      }
      if (hostOf(url) === 'geocoding-api.open-meteo.com') return { ok: true, json: async () => paris } as Response;
      return { ok: true, json: async () => current(0, 20) } as Response;
    });
    const { result, rerender } = renderHook(() => useWeather());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    settings = { weather: { ...settings.weather, location: 'Paris' } };
    rerender();
    await readyState(result);
    await act(async () => {
      gate.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    const state = await readyState(result);
    expect(state.data.city).toBe('Paris');
    expect(fetchMock.mock.calls.filter(([u]) => u.includes('latitude=9'))).toHaveLength(0);
  });

  it('a stale run held on the cache write does not overwrite', async () => {
    const gate = deferred<void>();
    let first = true;
    local.set.mockImplementation(async (items: Record<string, unknown>) => {
      if (first) {
        first = false;
        await gate.promise;
      }
      Object.assign(store, items);
    });
    fetchMock.mockImplementation(async (url: string) => {
      if (hostOf(url) === 'geocoding-api.open-meteo.com') {
        const body = url.includes('Berlin')
          ? { results: [{ latitude: 52.5, longitude: 13.4, name: 'Berlin' }] }
          : paris;
        return { ok: true, json: async () => body } as Response;
      }
      return { ok: true, json: async () => current(0, 20) } as Response;
    });
    settings.weather.location = 'Berlin';
    const { result, rerender } = renderHook(() => useWeather());
    await waitFor(() => expect(local.set).toHaveBeenCalled());
    settings = { weather: { ...settings.weather, location: 'Paris' } };
    rerender();
    await waitFor(() => expect(result.current.status === 'ready' && result.current.data.city).toBe('Paris'));
    await act(async () => {
      gate.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect((await readyState(result)).data.city).toBe('Paris');
  });

  it('a stale run held on the initial cache read does not show the cache', async () => {
    const gate = deferred<void>();
    let first = true;
    store.weatherCache = {
      temp: 1,
      condition: 'Clear',
      description: 'Clear sky',
      isDay: true,
      city: 'Cached',
      unit: 'C',
      timestamp: NOW,
    } satisfies WeatherData;
    local.get.mockImplementation(async (keys: string[]) => {
      if (first) {
        first = false;
        await gate.promise;
      }
      return { [keys[0]]: store[keys[0]] };
    });
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { result, rerender } = renderHook(() => useWeather());
    await waitFor(() => expect(local.get).toHaveBeenCalled());
    settings = { weather: { ...settings.weather, unit: 'F' } };
    rerender();
    await readyState(result);
    await act(async () => {
      gate.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    // Only the second run (unit F) may show the cache: 1 °C -> 34 °F.
    expect((await readyState(result)).displayTemp).toBe(34);
  });
});
