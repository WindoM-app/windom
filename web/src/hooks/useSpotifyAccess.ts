import { useEffect, useState } from 'react';
import { useSettingsSection } from '../contexts/SettingsContext';
import { localStore } from '../lib/chrome-storage';
import { SPOTIFY_DEVICE_KEY, loadDeviceConnection } from '../lib/spotify-device';
import type { SpotifySource } from '../lib/spotify-source';

export interface SpotifyDeviceState {
  connected: boolean;
  player: boolean;
  clientId: string;
}

/** The sign-in kept on this device; null until storage has answered. */
export function useSpotifyDeviceState(): SpotifyDeviceState | null {
  const [state, setState] = useState<SpotifyDeviceState | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const connection = await loadDeviceConnection();
      if (!live) return;
      const next = {
        connected: connection !== null,
        player: connection?.player === true,
        clientId: connection?.clientId ?? '',
      };
      // Renewing a token rewrites the key; that is no change here.
      setState((prev) =>
        prev && prev.connected === next.connected && prev.player === next.player && prev.clientId === next.clientId
          ? prev
          : next,
      );
    };
    void load();
    const stop = localStore.onChange((changes) => {
      if (SPOTIFY_DEVICE_KEY in changes) void load();
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  return state;
}

/**
 * How this browser reaches Spotify. A sign-in on the device wins over the
 * account link. `source` is null when there is neither, and until that is known.
 */
export function useSpotifyAccess(): { source: SpotifySource | null; player: boolean } {
  const linked = useSettingsSection('integrations').spotify.connected;
  const device = useSpotifyDeviceState();
  if (!device) return { source: null, player: false };
  if (device.connected) return { source: 'device', player: device.player };
  return { source: linked ? 'server' : null, player: false };
}
