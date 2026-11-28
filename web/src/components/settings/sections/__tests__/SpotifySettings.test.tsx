import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { defaultSettings, type Settings } from '../../../../types/settings';

vi.mock('../../../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../../contexts/SettingsContext', () => ({
  useSettings: vi.fn(),
  useSettingsSection: vi.fn(() => ({ spotify: { connected: false } })),
}));
vi.mock('../../../../lib/api', () => ({ apiPost: vi.fn(), apiFetch: vi.fn() }));

import { useAuth } from '../../../../contexts/AuthContext';
import { useSettings } from '../../../../contexts/SettingsContext';
import { apiPost } from '../../../../lib/api';
import { SpotifySettings } from '../SpotifySettings';

const REDIRECT = 'https://abcdef.chromiumapp.org/';
const AUTH_URL = 'https://accounts.spotify.com/authorize?state=s-1';
const update = vi.fn().mockResolvedValue(true);
let settings: Settings;
let redirect: string | undefined;

beforeEach(() => {
  settings = structuredClone(defaultSettings);
  redirect = `${REDIRECT}?code=c&state=s-1`;
  sessionStorage.clear();
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'u1' } } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(useSettings).mockImplementation(() => ({ settings, update }) as unknown as ReturnType<typeof useSettings>);
  vi.mocked(apiPost).mockImplementation(async (path: string) =>
    path.endsWith('/start') ? { authUrl: AUTH_URL } : { status: 'linked' },
  );
  const g = globalThis as unknown as { chrome: Record<string, unknown> };
  g.chrome.identity = {
    getRedirectURL: () => REDIRECT,
    launchWebAuthFlow: vi.fn((_o: unknown, cb: (u?: string) => void) => cb(redirect)),
  };
  g.chrome.runtime = { lastError: undefined };
});

function enterClientIdAndConnect(id: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Spotify Client ID' }), { target: { value: `  ${id} ` } });
  fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));
}

describe('SpotifySettings', () => {
  it('saves the trimmed client ID only after the account is linked', async () => {
    render(<SpotifySettings />);
    await screen.findByRole('textbox', { name: 'Spotify Client ID' });

    enterClientIdAndConnect('my-client');

    await waitFor(() =>
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ windom_spotify_client_id: 'my-client' }),
    );
    expect(update).toHaveBeenCalledWith('integrations', {
      spotify: { ...settings.integrations.spotify, connected: true },
    });
    expect(vi.mocked(apiPost).mock.calls[0][1]).toMatchObject({ clientId: 'my-client' });
  });

  it('keeps no client ID and shows the Spotify wording when the user cancels', async () => {
    redirect = undefined;
    (globalThis as unknown as { chrome: { runtime: unknown } }).chrome.runtime = {
      lastError: { message: 'The user did not approve access.' },
    };
    render(<SpotifySettings />);
    await screen.findByRole('textbox', { name: 'Spotify Client ID' });

    enterClientIdAndConnect('my-client');

    expect(await screen.findByText('Connection cancelled.')).toBeTruthy();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('reconnects with the saved app once Spotify access has expired', async () => {
    vi.mocked(chrome.storage.local.get).mockResolvedValue({ windom_spotify_client_id: 'saved-client' } as never);
    settings.integrations.spotify.connected = true;
    render(<SpotifySettings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
    expect(vi.mocked(apiPost).mock.calls[0][1]).toMatchObject({ clientId: 'saved-client' });
  });
});

describe('SpotifySettings without an account', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ user: null } as unknown as ReturnType<typeof useAuth>);
  });

  it('offers the sign-in on this device and no account form', async () => {
    render(<SpotifySettings />);
    expect(await screen.findByRole('button', { name: 'Sign in on this device' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save & Connect' })).toBeNull();
    expect(screen.queryByText('Show top tracks in sidebar')).toBeNull();
  });

  it('shows the playback switch and top tracks once signed in on the device', async () => {
    vi.mocked(chrome.storage.local.get).mockResolvedValue({
      windom_spotify: { v: 1, clientId: 'app', refreshToken: 'r', scopes: '' },
    } as never);
    render(<SpotifySettings />);
    expect(await screen.findByRole('checkbox', { name: /Play music inside WindoM/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Show top tracks/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in on this device' })).toBeNull();
  });
});
