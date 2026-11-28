import { useState } from 'react';
import { loadSpotifyClientId, mapSpotifyConnectError, saveSpotifyClientId } from '../lib/spotify-oauth';
import { setDevicePlayer, signInOnDevice } from '../lib/spotify-device';
import { closePlayer, removeDeviceSpotify } from '../lib/spotify-player';

/** Sign in, sign out and the playback switch for the connection on this device. */
export function useSpotifyDevice() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(mapSpotifyConnectError(err, true));
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    error,
    clearError: () => setError(''),
    loadClientId: loadSpotifyClientId,
    signIn: (clientId: string) =>
      run(async () => {
        await signInOnDevice(clientId);
        // Saved only after a successful sign-in, so a mistyped ID is never kept.
        await saveSpotifyClientId(clientId);
      }),
    signOut: () => run(removeDeviceSpotify),
    setPlayer: (enabled: boolean) =>
      run(async () => {
        await setDevicePlayer(enabled);
        if (!enabled) await closePlayer();
      }),
  };
}
