import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SIDEBAR_TAB_KEY } from '../../../lib/sidebar-sections';

const state = vi.hoisted(() => ({
  settings: {
    general: { showHistory: true, showTodo: true },
    integrations: {
      spotify: { showTopTracks: true },
      gmail: { connected: true, show: true },
      github: { connected: true, show: true },
    },
  },
  source: 'device' as 'device' | null,
  pinned: new Set<string>(),
}));

vi.mock('../../../contexts/SettingsContext', () => ({ useSettings: () => ({ settings: state.settings }) }));
vi.mock('../../../hooks/useSpotifyAccess', () => ({ useSpotifyAccess: () => ({ source: state.source }) }));
vi.mock('../../../hooks/useDashboardLayout', () => ({ useSectionsOnGrid: () => state.pinned }));
vi.mock('../../../hooks/useLiquidGlass', () => ({ useLiquidGlass: vi.fn() }));
vi.mock('../../sidebar/HistorySection', () => ({ HistorySection: () => <p>history body</p> }));
vi.mock('../../sidebar/TodoSection', () => ({ TodoSection: () => <p>todo body</p> }));
vi.mock('../../sidebar/CalendarSection', () => ({ CalendarSection: () => <p>calendar body</p> }));
vi.mock('../../spotify/SpotifyTopTracks', () => ({ SpotifyTopTracks: () => <p>toptracks body</p> }));
vi.mock('../../gmail/GmailWidget', () => ({ GmailWidget: () => <p>gmail body</p> }));
vi.mock('../../github/GitHubWidget', () => ({ GitHubWidget: () => <p>github body</p> }));

const { RightSidebar } = await import('../RightSidebar');

const ALL = ['History', 'Tasks', 'Calendar', 'Top tracks', 'Gmail', 'GitHub'];
const tabNames = () => screen.queryAllByRole('tab', { hidden: true }).map((t) => t.textContent);
const panel = () => screen.getByRole('tabpanel', { hidden: true });

async function renderSidebar(remembered?: string) {
  if (remembered) (chrome.storage.local.get as unknown as Mock).mockResolvedValue({ [SIDEBAR_TAB_KEY]: remembered });
  render(<RightSidebar />);
  // Let the remembered tab load.
  await act(async () => {});
}

beforeEach(() => {
  state.settings.general = { showHistory: true, showTodo: true };
  state.settings.integrations.spotify.showTopTracks = true;
  state.settings.integrations.gmail = { connected: true, show: true };
  state.settings.integrations.github = { connected: true, show: true };
  state.source = 'device';
  state.pinned = new Set();
});

describe('RightSidebar tabs', () => {
  it('has one tab per shown section, in order, and shows only the selected one', async () => {
    await renderSidebar();
    expect(tabNames()).toEqual(ALL);
    expect(panel().textContent).toBe('history body');
    expect(screen.queryByText('todo body')).toBeNull();
  });

  it('leaves out sections pinned to the grid, switched off or not connected', async () => {
    state.pinned = new Set(['todo']);
    state.settings.general.showHistory = false;
    state.settings.integrations.gmail.connected = false;
    state.source = null;
    await renderSidebar();
    expect(tabNames()).toEqual(['Calendar', 'GitHub']);
  });

  it('switches with a click and with the arrows, and remembers the pick on this device', async () => {
    await renderSidebar();
    fireEvent.click(screen.getByRole('tab', { name: 'Calendar', hidden: true }));
    expect(panel().textContent).toBe('calendar body');
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({ [SIDEBAR_TAB_KEY]: 'calendar' });

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Calendar', hidden: true }), { key: 'ArrowRight' });
    expect(panel().textContent).toBe('toptracks body');
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({ [SIDEBAR_TAB_KEY]: 'toptracks' });
  });

  it('opens on the remembered tab', async () => {
    await renderSidebar('gmail');
    expect(panel().textContent).toBe('gmail body');
  });

  it('falls back to the first tab when the remembered one is pinned', async () => {
    state.pinned = new Set(['gmail']);
    await renderSidebar('gmail');
    expect(panel().textContent).toBe('history body');
    expect(tabNames()).not.toContain('Gmail');
  });

  it('focuses the selected tab on open', async () => {
    await renderSidebar('calendar');
    fireEvent.click(screen.getByRole('button', { name: 'Open sidebar' }));
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Calendar' }));
  });

  it('shows a lone section without a tab list', async () => {
    state.pinned = new Set(['history', 'todo', 'calendar', 'toptracks', 'gmail']);
    await renderSidebar();
    expect(screen.queryByRole('tablist', { hidden: true })).toBeNull();
    expect(screen.getByText('github body')).toBeTruthy();
  });

  it('shows the hint to arrange widgets when every section is on the grid', async () => {
    state.pinned = new Set(['history', 'todo', 'calendar', 'toptracks', 'gmail', 'github']);
    await renderSidebar();
    expect(screen.queryByRole('tablist', { hidden: true })).toBeNull();
    expect(screen.getByText(/your pinned sections are on the dashboard/)).toBeTruthy();
  });
});
