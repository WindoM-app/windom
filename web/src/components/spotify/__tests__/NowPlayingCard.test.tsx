import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NowPlayingCard, SpotifyCorner } from '../NowPlayingCard';
import { formatTrackTime as formatTime } from '../../../utils/time';

const control = vi.fn();
const spotify = {
  isPlaying: true,
  progressMs: 65_000,
  track: {
    name: 'Song',
    artist: 'Artist',
    album: 'Album',
    albumArt: 'https://i.scdn.co/image/x',
    durationMs: 187_000,
    url: 'https://open.spotify.com/track/1',
  } as { name: string; artist: string; album: string; albumArt: string | null; durationMs: number; url: string } | null,
  player: true,
  problem: null,
  busy: false,
  control,
  openSpotify: vi.fn(),
  refreshIfStale: vi.fn(),
};
const access = { source: 'device' as string | null, player: true };
const embed = { item: null as { type: string; id: string } | null };

vi.mock('../../../hooks/useSpotify', () => ({ useSpotify: () => spotify }));
vi.mock('../../../hooks/useSpotifyAccess', () => ({ useSpotifyAccess: () => access }));
vi.mock('../../../hooks/useSpotifyEmbed', () => ({
  useSpotifyEmbedItem: () => embed,
  useOnePlayingTab: () => ({ current: null }),
}));
vi.mock('../../../hooks/useLiquidGlass', () => ({ useLiquidGlass: () => ({ current: null }) }));

beforeEach(() => {
  vi.clearAllMocks();
  access.source = 'device';
  access.player = true;
  embed.item = null;
  spotify.isPlaying = true;
});

it('formats times as m:ss', () => {
  expect(formatTime(0)).toBe('0:00');
  expect(formatTime(65_400)).toBe('1:05');
  expect(formatTime(187_000)).toBe('3:07');
});

describe('NowPlayingCard', () => {
  it('shows the track, its cover, the times and links to Spotify', () => {
    render(<NowPlayingCard />);
    expect(screen.getByRole('link', { name: 'Song' }).getAttribute('href')).toBe('https://open.spotify.com/track/1');
    expect(screen.getByText('Artist')).toBeTruthy();
    expect(screen.getByAltText('Cover of Album')).toBeTruthy();
    expect(screen.getByText('1:05 of 3:07')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open in Spotify' })).toBeTruthy();
  });

  it('sends playback commands', () => {
    render(<NowPlayingCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous track' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play in WindoM' }));
    expect(control.mock.calls).toEqual([['pause'], ['next'], ['previous'], ['play', { here: true }]]);
  });

  it('says when nothing is playing, and still offers play and the library', () => {
    spotify.track = null;
    spotify.isPlaying = false;
    render(<NowPlayingCard />);
    expect(screen.getByText('Nothing playing')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Browse music' })).toBeTruthy();
    spotify.track = {
      name: 'Song',
      artist: 'Artist',
      album: 'Album',
      albumArt: 'https://i.scdn.co/image/x',
      durationMs: 187_000,
      url: 'https://open.spotify.com/track/1',
    };
  });
});

describe('SpotifyCorner', () => {
  const card = () => screen.queryByRole('group', { name: 'Spotify player' });

  it('is the card when signed in and WindoM plays the music', () => {
    embed.item = { type: 'playlist', id: 'p' };
    render(<SpotifyCorner />);
    expect(card()).toBeTruthy();
  });

  it('is the card when signed in without a pasted link', () => {
    access.player = false;
    render(<SpotifyCorner />);
    expect(card()).toBeTruthy();
  });

  it("keeps Spotify's embed for a pasted link when WindoM does not play the music", () => {
    access.player = false;
    embed.item = { type: 'playlist', id: 'p' };
    render(<SpotifyCorner />);
    expect(card()).toBeNull();
    expect(screen.getByTitle('Spotify player')).toBeTruthy();
  });

  it('is the embed (or nothing) without a sign-in', () => {
    access.source = null;
    render(<SpotifyCorner />);
    expect(card()).toBeNull();
  });
});
