import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpotifyPlaybackProvider, useSpotify } from '../useSpotify';

const { fetchNowPlaying, api } = vi.hoisted(() => {
  const fetchNowPlaying = vi.fn();
  // spotifyFor returns one object per source, so the hook's callbacks stay stable.
  return {
    fetchNowPlaying,
    api: { fetchNowPlaying, sendPlaybackCommand: () => Promise.resolve({ ok: true, data: null }) },
  };
});
const access = { source: 'device', player: false };
vi.mock('../useSpotifyAccess', () => ({ useSpotifyAccess: () => access }));
vi.mock('../../lib/spotify-source', () => ({ spotifyFor: () => api, deviceSpotify: {} }));

function Consumer() {
  const { track } = useSpotify();
  return <span>{track?.name ?? 'none'}</span>;
}

beforeEach(() => {
  fetchNowPlaying.mockResolvedValue({
    ok: true,
    data: {
      isPlaying: false,
      progressMs: 0,
      track: { name: 'Song', artist: '', album: '', albumArt: null, durationMs: 1000, url: '' },
    },
  });
});
afterEach(() => vi.clearAllMocks());

it('two consumers share one poll', async () => {
  const { getAllByText } = render(
    <SpotifyPlaybackProvider>
      <Consumer />
      <Consumer />
    </SpotifyPlaybackProvider>,
  );
  await act(async () => {});
  expect(fetchNowPlaying).toHaveBeenCalledTimes(1);
  expect(getAllByText('Song')).toHaveLength(2);
});

it('does not poll while nothing shows Spotify', async () => {
  render(<SpotifyPlaybackProvider>{null}</SpotifyPlaybackProvider>);
  await act(async () => {});
  expect(fetchNowPlaying).not.toHaveBeenCalled();
});
