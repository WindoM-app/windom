import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LINKS } from '../lib/quick-links';
import type { QuickLink } from '../types/settings';
import { useLinks } from './useLinks';

const state = vi.hoisted(() => ({
  quickLinks: [] as unknown[],
  update: undefined as unknown as ReturnType<typeof vi.fn>,
}));
vi.mock('../contexts/SettingsContext', () => ({
  useSettings: () => ({
    loaded: true,
    update: state.update,
    settings: {
      widgets: {
        showLinks: true,
        showFocus: true,
        showQuotes: true,
        quoteSource: 'local',
        quickLinks: state.quickLinks,
      },
    },
  }),
}));

const L = (name: string, url: string, id: string): QuickLink => ({ name, url, icon: '', id });
type Saved = Awaited<ReturnType<ReturnType<typeof useLinks>['addLink']>>;

beforeEach(() => {
  state.quickLinks = [L('A', 'https://a.com', 'a')];
  state.update = vi.fn().mockResolvedValue(true);
});

describe('useLinks', () => {
  it('assigns ids to old data without writing on load', () => {
    state.quickLinks = [{ name: 'A', url: 'https://a.com', icon: '' }];
    const { result } = renderHook(() => useLinks());
    expect(result.current.links[0]!.id).toBe('m0');
    expect(state.update).not.toHaveBeenCalled();
  });

  it('enforces the maximum on load', () => {
    state.quickLinks = Array.from({ length: MAX_LINKS + 3 }, (_, i) => L('n', `https://e${i}.com`, `i${i}`));
    const { result } = renderHook(() => useLinks());
    expect(result.current.links).toHaveLength(MAX_LINKS);
  });

  it('saves a valid link with an id', async () => {
    const { result } = renderHook(() => useLinks());
    let r: Saved | undefined;
    await act(async () => {
      r = await result.current.addLink({ name: 'B', url: 'https://b.com', icon: '' });
    });
    expect(r!.ok).toBe(true);
    const saved = state.update.mock.calls[0]![1].quickLinks as QuickLink[];
    expect(saved).toHaveLength(2);
    expect(saved[1]!.id).toBeTruthy();
  });

  it('refuses a name over 60 and a URL over 512 instead of writing', async () => {
    const { result } = renderHook(() => useLinks());
    await act(async () => {
      const a = await result.current.addLink({ name: 'x'.repeat(61), url: 'https://b.com', icon: '' });
      const b = await result.current.addLink({ name: 'x', url: 'https://b.com/' + 'a'.repeat(600), icon: '' });
      expect(a.ok || b.ok).toBe(false);
    });
    expect(state.update).not.toHaveBeenCalled();
  });

  it('refuses past the maximum with a message', async () => {
    state.quickLinks = Array.from({ length: MAX_LINKS }, (_, i) => L('n', `https://e${i}.com`, `i${i}`));
    const { result } = renderHook(() => useLinks());
    let r: Saved | undefined;
    await act(async () => {
      r = await result.current.addLink({ name: 'B', url: 'https://b.com', icon: '' });
    });
    expect(r!).toMatchObject({ ok: false, reason: 'full' });
    expect(state.update).not.toHaveBeenCalled();
  });

  it('measures the sync item and reports too-large instead of a silent failed write', async () => {
    state.quickLinks = Array.from({ length: 20 }, (_, i) =>
      L('ש'.repeat(60), `https://e.com/${'a'.repeat(450)}${i}`, `i${i}`),
    );
    const { result } = renderHook(() => useLinks());
    let r: Saved | undefined;
    await act(async () => {
      r = await result.current.addLink({ name: 'ש'.repeat(60), url: 'https://b.com/' + 'a'.repeat(480), icon: '' });
    });
    expect(r!).toMatchObject({ ok: false, reason: 'too-large' });
    expect(state.update).not.toHaveBeenCalled();
  });

  it('reports a failed storage write', async () => {
    state.update = vi.fn().mockResolvedValue(false);
    const { result } = renderHook(() => useLinks());
    let r: Saved | undefined;
    await act(async () => {
      r = await result.current.addLink({ name: 'B', url: 'https://b.com', icon: '' });
    });
    expect(r!).toMatchObject({ ok: false, reason: 'failed' });
  });
});
