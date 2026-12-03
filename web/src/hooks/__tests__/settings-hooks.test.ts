import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, type QuickLink, type Settings } from '../../types/settings';

// The hooks read settings through the context; a plain object stands in for it
// so each test can set exactly what it needs.
const ctx = vi.hoisted(() => ({
  settings: null as unknown as Settings,
  update: vi.fn(),
  apiGet: vi.fn(),
}));

vi.mock('../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: ctx.settings, update: ctx.update }),
  useSettingsSection: (s: keyof Settings) => ctx.settings[s],
}));
vi.mock('../../lib/api', () => ({ apiGet: ctx.apiGet }));

import { setGmailAvailable } from '../../lib/server-features';
import { useClock } from '../useClock';
import { useGitHub } from '../useGitHub';
import { useGmail } from '../useGmail';
import { useGreeting } from '../useGreeting';
import { useLinks } from '../useLinks';
import { useGmailAvailable } from '../useServerFeatures';

const withSettings = (patch: Partial<{ [K in keyof Settings]: Partial<Settings[K]> }>): Settings => {
  const next = { ...defaultSettings } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    next[k] = { ...(defaultSettings as unknown as Record<string, object>)[k], ...v };
  }
  return next as unknown as Settings;
};

const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
  ctx.settings = defaultSettings;
  ctx.update.mockReset();
  ctx.apiGet.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useClock', () => {
  const clockSettings = (c: Partial<Settings['clock']>) => withSettings({ clock: c });

  it('formats from settings and ticks every second', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 0, 17, 13, 5, 8));
    ctx.settings = clockSettings({ timeFormat: '12h', showSeconds: true, leadingZero: true });
    const { result } = renderHook(() => useClock());
    expect(result.current).toEqual({ time: '01:05:08', ampm: 'PM' });

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toEqual({ time: '01:05:09', ampm: 'PM' });
    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(result.current).toEqual({ time: '01:05:09', ampm: 'PM' });
  });

  it('uses 24h without seconds when set so', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 0, 17, 13, 5, 8));
    ctx.settings = clockSettings({ timeFormat: '24h', showSeconds: false, leadingZero: false });
    const { result, rerender } = renderHook(() => useClock());
    expect(result.current).toEqual({ time: '13:05' });

    ctx.settings = clockSettings({ timeFormat: '12h', showSeconds: false, leadingZero: false });
    rerender();
    expect(result.current).toEqual({ time: '1:05', ampm: 'PM' });
  });

  it('has the time on its very first render', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 0, 17, 9, 4, 0));
    ctx.settings = clockSettings({ timeFormat: '24h', showSeconds: false });
    const renders: unknown[] = [];
    renderHook(() => {
      const c = useClock();
      renders.push(c);
      return c;
    });
    expect(renders[0]).toEqual({ time: '09:04' });
  });

  it('stops ticking on unmount', () => {
    vi.useFakeTimers();
    ctx.settings = clockSettings({ timeFormat: '24h' });
    const { unmount } = renderHook(() => useClock());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useGreeting', () => {
  it('starts from the hour and updates every minute', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 0, 17, 11, 59, 30));
    const { result, unmount } = renderHook(() => useGreeting());
    expect(result.current).toBe('Good morning');
    act(() => {
      vi.advanceTimersByTime(59_999);
    });
    expect(result.current).toBe('Good morning');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('Good afternoon');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useGmailAvailable', () => {
  it('follows the server feature store', () => {
    setGmailAvailable(false);
    const { result } = renderHook(() => useGmailAvailable());
    expect(result.current).toBe(false);
    act(() => setGmailAvailable(true));
    expect(result.current).toBe(true);
    act(() => setGmailAvailable(false));
    expect(result.current).toBe(false);
  });
});

describe('useGitHub', () => {
  const github = (connected: boolean) =>
    withSettings({
      integrations: {
        ...defaultSettings.integrations,
        github: { ...defaultSettings.integrations.github, connected },
      },
    });
  const summary = { notificationCount: 3, reviewRequested: 1, assignedIssues: 2, username: 'octo' };

  beforeEach(() => vi.useFakeTimers());

  it('does nothing while disconnected', async () => {
    ctx.settings = github(false);
    const { result } = renderHook(() => useGitHub());
    await flush();
    expect(ctx.apiGet).not.toHaveBeenCalled();
    expect(result.current).toEqual({ summary: null, loading: false, error: null, githubConnected: false });
  });

  it('loads the summary, then polls every minute', async () => {
    ctx.settings = github(true);
    ctx.apiGet.mockResolvedValue(summary);
    const { result } = renderHook(() => useGitHub());
    expect(result.current.loading).toBe(true);
    await flush();
    expect(ctx.apiGet).toHaveBeenCalledWith('/github/summary');
    expect(result.current).toEqual({ summary, loading: false, error: null, githubConnected: true });

    await act(async () => vi.advanceTimersByTimeAsync(59_999));
    expect(ctx.apiGet).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(ctx.apiGet).toHaveBeenCalledTimes(2);
  });

  it('reports an error, and clears it on the next good answer', async () => {
    ctx.settings = github(true);
    ctx.apiGet.mockRejectedValueOnce(new Error('rate limited'));
    const { result } = renderHook(() => useGitHub());
    await flush();
    expect(result.current.error).toBe('rate limited');
    expect(result.current.loading).toBe(false);
    expect(result.current.summary).toBeNull();

    ctx.apiGet.mockResolvedValueOnce(summary);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(result.current.error).toBeNull();
    expect(result.current.summary).toEqual(summary);
  });

  it('clears an error when disconnected', async () => {
    ctx.settings = github(true);
    ctx.apiGet.mockRejectedValue(new Error('boom'));
    const { result, rerender } = renderHook(() => useGitHub());
    await flush();
    expect(result.current.error).toBe('boom');
    ctx.settings = github(false);
    rerender();
    await flush();
    expect(result.current.error).toBeNull();
  });

  it('mounts disconnected without an error', async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    ctx.settings = github(false);
    const { result } = renderHook(() => useGitHub());
    await flush();
    window.removeEventListener('error', onError);
    const logged = spy.mock.calls.length;
    spy.mockRestore();
    expect(errors).toEqual([]);
    expect(logged).toBe(0);
    expect(result.current.githubConnected).toBe(false);
  });

  it('uses a generic message for a non-Error rejection', async () => {
    ctx.settings = github(true);
    ctx.apiGet.mockRejectedValue('nope');
    const { result } = renderHook(() => useGitHub());
    await flush();
    expect(result.current.error).toBe('Failed to load GitHub');
  });

  it('clears and stops polling when disconnected', async () => {
    ctx.settings = github(true);
    ctx.apiGet.mockResolvedValue(summary);
    const { result, rerender } = renderHook(() => useGitHub());
    await flush();
    expect(result.current.summary).toEqual(summary);

    ctx.settings = github(false);
    rerender();
    await flush();
    expect(result.current).toEqual({ summary: null, loading: false, error: null, githubConnected: false });
    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(ctx.apiGet).toHaveBeenCalledTimes(1);
  });

  it('stops polling on unmount', async () => {
    ctx.settings = github(true);
    ctx.apiGet.mockResolvedValue(summary);
    const { unmount } = renderHook(() => useGitHub());
    await flush();
    unmount();
    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(ctx.apiGet).toHaveBeenCalledTimes(1);
  });
});

describe('useGmail', () => {
  const gmail = (connected: boolean) =>
    withSettings({
      integrations: {
        ...defaultSettings.integrations,
        gmail: { ...defaultSettings.integrations.gmail, connected },
      },
    });
  const summary = { unreadCount: 2, messages: [{ id: '1', from: 'a', subject: 's', snippet: 'x', date: 'd' }] };

  beforeEach(() => {
    vi.useFakeTimers();
    setGmailAvailable(true);
  });
  afterEach(() => setGmailAvailable(false));

  it('does nothing while disconnected', async () => {
    ctx.settings = gmail(false);
    const { result } = renderHook(() => useGmail());
    await flush();
    expect(ctx.apiGet).not.toHaveBeenCalled();
    expect(result.current).toEqual({ summary: null, loading: false, error: null, gmailConnected: false });
  });

  it('does nothing when the server does not offer Gmail, even if connected', async () => {
    setGmailAvailable(false);
    ctx.settings = gmail(true);
    const { result } = renderHook(() => useGmail());
    await flush();
    expect(ctx.apiGet).not.toHaveBeenCalled();
    expect(result.current.gmailConnected).toBe(false);
  });

  it('loads the summary, then polls every 45 seconds', async () => {
    ctx.settings = gmail(true);
    ctx.apiGet.mockResolvedValue(summary);
    const { result } = renderHook(() => useGmail());
    expect(result.current.loading).toBe(true);
    await flush();
    expect(ctx.apiGet).toHaveBeenCalledWith('/gmail/summary');
    expect(result.current).toEqual({ summary, loading: false, error: null, gmailConnected: true });

    await act(async () => vi.advanceTimersByTimeAsync(44_999));
    expect(ctx.apiGet).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(ctx.apiGet).toHaveBeenCalledTimes(2);
  });

  it('reports an error, and clears it on the next good answer', async () => {
    ctx.settings = gmail(true);
    ctx.apiGet.mockRejectedValueOnce(new Error('401'));
    const { result } = renderHook(() => useGmail());
    await flush();
    expect(result.current.error).toBe('401');
    expect(result.current.loading).toBe(false);

    ctx.apiGet.mockResolvedValueOnce(summary);
    await act(async () => vi.advanceTimersByTimeAsync(45_000));
    expect(result.current.error).toBeNull();
    expect(result.current.summary).toEqual(summary);
  });

  it('clears an error when disconnected', async () => {
    ctx.settings = gmail(true);
    ctx.apiGet.mockRejectedValue(new Error('boom'));
    const { result, rerender } = renderHook(() => useGmail());
    await flush();
    expect(result.current.error).toBe('boom');
    ctx.settings = gmail(false);
    rerender();
    await flush();
    expect(result.current.error).toBeNull();
  });

  it('mounts disconnected without an error', async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    ctx.settings = gmail(false);
    const { result } = renderHook(() => useGmail());
    await flush();
    window.removeEventListener('error', onError);
    const logged = spy.mock.calls.length;
    spy.mockRestore();
    expect(errors).toEqual([]);
    expect(logged).toBe(0);
    expect(result.current.gmailConnected).toBe(false);
  });

  it('uses a generic message for a non-Error rejection', async () => {
    ctx.settings = gmail(true);
    ctx.apiGet.mockRejectedValue(42);
    const { result } = renderHook(() => useGmail());
    await flush();
    expect(result.current.error).toBe('Failed to load Gmail');
  });

  it('clears and stops polling when the server withdraws Gmail', async () => {
    ctx.settings = gmail(true);
    ctx.apiGet.mockResolvedValue(summary);
    const { result } = renderHook(() => useGmail());
    await flush();
    expect(result.current.summary).toEqual(summary);

    act(() => setGmailAvailable(false));
    await flush();
    expect(result.current).toEqual({ summary: null, loading: false, error: null, gmailConnected: false });
    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(ctx.apiGet).toHaveBeenCalledTimes(1);
  });

  it('stops polling on unmount', async () => {
    ctx.settings = gmail(true);
    ctx.apiGet.mockResolvedValue(summary);
    const { unmount } = renderHook(() => useGmail());
    await flush();
    unmount();
    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(ctx.apiGet).toHaveBeenCalledTimes(1);
  });
});

describe('useLinks', () => {
  const link = (n: number): QuickLink => ({ name: `L${n}`, url: `https://l${n}.example`, icon: '' });
  const withLinks = (quickLinks: QuickLink[] | undefined) =>
    withSettings({ widgets: { ...defaultSettings.widgets, quickLinks } as Settings['widgets'] });
  const written = () => ctx.update.mock.lastCall;

  it('falls back to the default links when none are stored', () => {
    ctx.settings = withLinks(undefined);
    const { result } = renderHook(() => useLinks());
    expect(result.current.links).toEqual(defaultSettings.widgets.quickLinks);
  });

  it('writes through to the widgets section', () => {
    ctx.settings = withLinks([link(1)]);
    const { result } = renderHook(() => useLinks());
    result.current.setLinks([link(2)]);
    expect(written()).toEqual(['widgets', { quickLinks: [link(2)] }]);
  });

  it('adds the given link, or a placeholder when given nothing valid', () => {
    ctx.settings = withLinks([link(1)]);
    const { result } = renderHook(() => useLinks());
    result.current.addLink(link(2));
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), link(2)] }]);

    const placeholder = { name: 'New Link', url: 'https://', icon: '' };
    result.current.addLink();
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), placeholder] }]);
    // A click event or other junk is not a link.
    result.current.addLink({ name: 'x' } as unknown as QuickLink);
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), placeholder] }]);
    result.current.addLink({ url: 'x' } as unknown as QuickLink);
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), placeholder] }]);
    result.current.addLink(null as unknown as QuickLink);
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), placeholder] }]);
    result.current.addLink('https://x' as unknown as QuickLink);
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), placeholder] }]);
  });

  it('stops adding and inserting at 27 links', () => {
    const many = Array.from({ length: 27 }, (_, i) => link(i));
    ctx.settings = withLinks(many);
    const { result } = renderHook(() => useLinks());
    result.current.addLink(link(99));
    result.current.insertLink(0, link(99));
    expect(ctx.update).not.toHaveBeenCalled();

    ctx.settings = withLinks(many.slice(0, 26));
    const { result: under } = renderHook(() => useLinks());
    under.current.addLink(link(99));
    expect((written()![1] as { quickLinks: QuickLink[] }).quickLinks).toHaveLength(27);
    under.current.insertLink(0, link(98));
    expect((written()![1] as { quickLinks: QuickLink[] }).quickLinks[0]).toEqual(link(98));
  });

  it('removes and updates by index without touching the others', () => {
    ctx.settings = withLinks([link(1), link(2), link(3)]);
    const { result } = renderHook(() => useLinks());
    result.current.removeLink(1);
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), link(3)] }]);
    result.current.updateLink(2, link(9));
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), link(2), link(9)] }]);
    expect(ctx.settings.widgets.quickLinks).toEqual([link(1), link(2), link(3)]);
  });

  it('moves a link', () => {
    ctx.settings = withLinks([link(1), link(2), link(3)]);
    const { result } = renderHook(() => useLinks());
    result.current.moveLink(0, 2);
    expect(written()).toEqual(['widgets', { quickLinks: [link(2), link(3), link(1)] }]);
  });

  it('puts a link back at its index, clamped to the list', () => {
    ctx.settings = withLinks([link(1), link(2)]);
    const { result } = renderHook(() => useLinks());
    result.current.insertLink(1, link(9));
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), link(9), link(2)] }]);
    result.current.insertLink(-3, link(9));
    expect(written()).toEqual(['widgets', { quickLinks: [link(9), link(1), link(2)] }]);
    result.current.insertLink(10, link(9));
    expect(written()).toEqual(['widgets', { quickLinks: [link(1), link(2), link(9)] }]);
    expect(ctx.settings.widgets.quickLinks).toEqual([link(1), link(2)]);
  });
});
