import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { CalendarEvent } from '../../types/calendar';

let integrations: { calendar: { days: number; connected: boolean } };
vi.mock('../../contexts/SettingsContext', () => ({ useSettingsSection: () => integrations }));
vi.mock('../../lib/api', () => ({ apiGet: vi.fn(), getAccessToken: vi.fn() }));

import { apiGet, getAccessToken } from '../../lib/api';
import { useCalendar, formatEventDate } from '../useCalendar';

const DEBOUNCE = 500;
const NOW = new Date(2026, 2, 10, 12, 0, 0, 0);

let store: Record<string, unknown>;
const storage = chrome.storage as unknown as {
  sync: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> };
  onChanged: { addListener: ReturnType<typeof vi.fn>; removeListener: ReturnType<typeof vi.fn> };
};

const ev = (id: string, date: Date, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id,
  title: `t-${id}`,
  date: date.toISOString(),
  description: '',
  ...extra,
});

const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  integrations = { calendar: { days: 7, connected: false } };
  store = {};
  storage.sync.get.mockImplementation(async (keys: string[]) => {
    const out: Record<string, unknown> = {};
    for (const k of keys) if (k in store) out[k] = store[k];
    return out;
  });
  storage.sync.set.mockImplementation(async (items: Record<string, unknown>) => {
    Object.assign(store, items);
  });
  vi.mocked(apiGet).mockReset();
  vi.mocked(getAccessToken).mockReset();
  vi.mocked(getAccessToken).mockResolvedValue(null);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useCalendar - loading', () => {
  it('loads from the backend when connected, after the debounce', async () => {
    integrations.calendar = { days: 3, connected: true };
    const remote = [ev('r1', new Date(2026, 2, 11))];
    vi.mocked(apiGet).mockResolvedValue({ events: remote });
    const { result } = renderHook(() => useCalendar());
    expect(result.current.events).toEqual([]);
    expect(result.current.upcomingEvents).toEqual([]);
    await flush(DEBOUNCE - 1);
    expect(apiGet).not.toHaveBeenCalled();
    await flush(1);
    expect(apiGet).toHaveBeenCalledWith('/calendar/events?days=3');
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(result.current.events).toEqual(remote);
  });

  it('reads local events when not connected and signed out', async () => {
    const localEvents = [ev('l1', new Date(2026, 2, 12))];
    store.localEvents = localEvents;
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(getAccessToken).toHaveBeenCalled();
    expect(apiGet).not.toHaveBeenCalled();
    expect(result.current.events).toEqual(localEvents);
  });

  it('reads an empty list when nothing is stored', async () => {
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(storage.sync.get).toHaveBeenCalledWith(['localEvents']);
    expect(result.current.events).toEqual([]);
  });

  it('tries the backend when not connected but signed in', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('tok');
    vi.mocked(apiGet).mockResolvedValue({ events: [ev('r', NOW)] });
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(apiGet).toHaveBeenCalledWith('/calendar/events?days=7');
    expect(result.current.events.map((e) => e.id)).toEqual(['r']);
  });

  it('falls back to local events when the backend fails', async () => {
    integrations.calendar.connected = true;
    store.localEvents = [ev('l1', NOW)];
    const err = new Error('500');
    vi.mocked(apiGet).mockRejectedValue(err);
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(console.warn).toHaveBeenCalledWith('[calendar] Fetch failed, using cached:', err);
    expect(result.current.events.map((e) => e.id)).toEqual(['l1']);
  });

  it('falls back to an empty list when the backend fails and nothing is stored', async () => {
    integrations.calendar.connected = true;
    vi.mocked(apiGet).mockRejectedValue(new Error('500'));
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(result.current.events).toEqual([]);
  });

  it('debounces quick changes to the day count into one request', async () => {
    integrations.calendar = { days: 3, connected: true };
    vi.mocked(apiGet).mockResolvedValue({ events: [] });
    const { rerender } = renderHook(() => useCalendar());
    await flush(DEBOUNCE - 100);
    integrations = { calendar: { days: 5, connected: true } };
    rerender();
    await flush(DEBOUNCE - 1);
    expect(apiGet).not.toHaveBeenCalled();
    await flush(1);
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith('/calendar/events?days=5');
  });

  it('cancels a pending load on unmount', async () => {
    integrations.calendar.connected = true;
    const { unmount } = renderHook(() => useCalendar());
    unmount();
    await flush(DEBOUNCE * 2);
    expect(apiGet).not.toHaveBeenCalled();
  });
});

describe('useCalendar - cross-tab sync', () => {
  it('follows local event changes from other tabs while not connected', async () => {
    const { result, unmount } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(storage.onChanged.addListener).toHaveBeenCalledTimes(1);
    const listener = storage.onChanged.addListener.mock.calls[0][0];
    const next = [ev('x', NOW)];
    act(() => listener({ other: { newValue: 1 } }, 'sync'));
    expect(result.current.events).toEqual([]);
    act(() => listener({ localEvents: { newValue: next } }, 'local'));
    expect(result.current.events).toEqual([]);
    act(() => listener({ localEvents: { newValue: next } }, 'sync'));
    expect(result.current.events).toEqual(next);
    unmount();
    expect(storage.onChanged.removeListener).toHaveBeenCalledWith(listener);
  });

  it('stops listening once connected', async () => {
    vi.mocked(apiGet).mockResolvedValue({ events: [] });
    const { rerender } = renderHook(() => useCalendar());
    const listener = storage.onChanged.addListener.mock.calls[0][0];
    integrations = { calendar: { days: 7, connected: true } };
    rerender();
    expect(storage.onChanged.removeListener).toHaveBeenCalledWith(listener);
  });

  it('does not listen while connected', async () => {
    integrations.calendar.connected = true;
    vi.mocked(apiGet).mockResolvedValue({ events: [] });
    renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(storage.onChanged.addListener).not.toHaveBeenCalled();
  });
});

describe('useCalendar - editing', () => {
  it('adds an event with a generated id and saves the list', async () => {
    store.localEvents = [ev('a', new Date(2026, 2, 11))];
    vi.spyOn(Math, 'random').mockReturnValue(0.123456789);
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    await act(async () => {
      result.current.addEvent({ title: 'New', date: new Date(2026, 2, 12).toISOString(), description: 'd' });
    });
    const id = `evt_${NOW.getTime() + DEBOUNCE}_${(0.123456789).toString(36).slice(2, 9)}`;
    expect(id).toMatch(/^evt_\d+_[a-z0-9]{7}$/);
    const expected = [
      ev('a', new Date(2026, 2, 11)),
      { title: 'New', date: new Date(2026, 2, 12).toISOString(), description: 'd', id },
    ];
    expect(result.current.events).toEqual(expected);
    expect(store.localEvents).toEqual(expected);
  });

  it('removes an event and saves the list', async () => {
    store.localEvents = [ev('a', NOW), ev('b', NOW)];
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    await act(async () => {
      await result.current.removeEvent('a');
    });
    expect(result.current.events.map((e) => e.id)).toEqual(['b']);
    expect((store.localEvents as CalendarEvent[]).map((e) => e.id)).toEqual(['b']);
  });
});

describe('useCalendar - upcomingEvents', () => {
  it('keeps events from now to the end of the last day, sorted, at most five', async () => {
    const lastDay = new Date(2026, 2, 17, 23, 59, 59, 999);
    store.localEvents = [
      ev('past', new Date(NOW.getTime() - 1)),
      ev('end', lastDay),
      ev('after', new Date(lastDay.getTime() + 1)),
      ev('now', NOW),
      ev('d3', new Date(2026, 2, 13)),
      ev('d2', new Date(2026, 2, 12)),
      ev('d4', new Date(2026, 2, 14)),
      ev('d5', new Date(2026, 2, 15)),
    ];
    const { result, rerender } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    // Back to NOW so the render's "now" is exactly the 'now' event.
    vi.setSystemTime(NOW);
    rerender();
    expect(result.current.upcomingEvents.map((e) => e.id)).toEqual(['now', 'd2', 'd3', 'd4', 'd5']);

    store.localEvents = (store.localEvents as CalendarEvent[]).filter((e) => !['d4', 'd5'].includes(e.id));
    const { result: r2, rerender: rerender2 } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    vi.setSystemTime(NOW);
    rerender2();
    expect(r2.current.upcomingEvents.map((e) => e.id)).toEqual(['now', 'd2', 'd3', 'end']);
  });

  it('uses the configured number of days', async () => {
    integrations.calendar.days = 1;
    store.localEvents = [ev('tomorrow-late', new Date(2026, 2, 11, 23, 0)), ev('in2', new Date(2026, 2, 12, 0, 0))];
    const { result } = renderHook(() => useCalendar());
    await flush(DEBOUNCE);
    expect(result.current.upcomingEvents.map((e) => e.id)).toEqual(['tomorrow-late']);
  });
});

describe('formatEventDate', () => {
  it('says Today for an event today', () => {
    expect(formatEventDate(new Date(2026, 2, 10, 15, 5).toISOString())).toBe('Today at 3:05 PM');
    expect(formatEventDate(new Date(2026, 2, 10, 0, 0).toISOString())).toBe('Today at 12:00 AM');
  });

  it('says Tomorrow for an event tomorrow', () => {
    expect(formatEventDate(new Date(2026, 2, 11, 9, 30).toISOString())).toBe('Tomorrow at 9:30 AM');
  });

  it('gives the weekday and date otherwise', () => {
    expect(formatEventDate(new Date(2026, 2, 12, 18, 0).toISOString())).toBe('Thu, Mar 12 at 6:00 PM');
    expect(formatEventDate(new Date(2026, 2, 9, 18, 0).toISOString())).toBe('Mon, Mar 9 at 6:00 PM');
  });
});
