import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NowPlayingCard, SpotifyCorner } from '../NowPlayingCard';
import { formatTrackTime as formatTime } from '../../../utils/time';

const control = vi.fn();
const spotify = {
  isPlaying: true,
  progressMs: 65_000,
  track: {
    id: 'abc',
    name: 'Song',
    artist: 'Artist',
    album: 'Album',
    albumArt: 'https://i.scdn.co/image/x',
    durationMs: 187_000,
    url: 'https://open.spotify.com/track/1',
  } as {
    id?: string;
    name: string;
    artist: string;
    album: string;
    albumArt: string | null;
    durationMs: number;
    url: string;
  } | null,
  volume: 40 as number | null,
  shuffle: false,
  repeat: 'off' as 'off' | 'context' | 'track',
  player: true,
  problem: null,
  busy: false,
  control,
  setVolume: vi.fn(),
  seek: vi.fn(),
  setShuffle: vi.fn(),
  setRepeat: vi.fn(),
  addToQueue: vi.fn(),
  transfer: vi.fn(),
  openSpotify: vi.fn(),
  refreshIfStale: vi.fn(),
};
const access = { source: 'device' as string | null, player: true };
const embed = { item: null as { type: string; id: string } | null };

const controls = vi.hoisted(() => ({
  product: 'premium' as string,
  like: { liked: false as boolean | null, needsReconnect: false, failure: null as string | null, toggle: vi.fn() },
  devices: { devices: [] as unknown[], status: 'ready' as string },
}));
vi.mock('../../../hooks/useSpotify', () => ({ useSpotify: () => spotify }));
vi.mock('../../../hooks/useSpotifyControls', () => ({
  useSpotifyProduct: () => controls.product,
  useSpotifyLike: () => controls.like,
  useSpotifyDevices: () => controls.devices,
}));
vi.mock('../../../hooks/useSpotifyAccess', () => ({ useSpotifyAccess: () => access }));
vi.mock('../../../hooks/useSpotifyEmbed', () => ({
  useSpotifyEmbedItem: () => embed,
  useOnePlayingTab: () => ({ current: null }),
  useSpotifyEmbedTheme: () => ({ theme: 'cover', choose: () => {} }),
}));
vi.mock('../../../hooks/useLiquidGlass', () => ({ useLiquidGlass: () => ({ current: null }) }));

beforeEach(() => {
  vi.clearAllMocks();
  access.source = 'device';
  access.player = true;
  embed.item = null;
  spotify.isPlaying = true;
  spotify.repeat = 'off';
  controls.product = 'premium';
  controls.like.liked = false;
  controls.like.needsReconnect = false;
  controls.like.failure = null;
  controls.devices.devices = [];
  controls.devices.status = 'ready';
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
      id: 'abc',
      name: 'Song',
      artist: 'Artist',
      album: 'Album',
      albumArt: 'https://i.scdn.co/image/x',
      durationMs: 187_000,
      url: 'https://open.spotify.com/track/1',
    };
  });
});

describe('player extras', () => {
  const dev = (over: object) => ({
    id: 'd',
    name: 'Kitchen',
    type: 'Speaker',
    isActive: false,
    volume: 10,
    isRestricted: false,
    ...over,
  });

  it('sends shuffle, repeat (cycling), queue and like', () => {
    spotify.addToQueue.mockResolvedValue(true);
    spotify.repeat = 'context';
    render(<NowPlayingCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Repeat all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save to Liked Songs' }));
    expect(spotify.setShuffle).toHaveBeenCalledWith(true);
    expect(spotify.setRepeat).toHaveBeenCalledWith('track');
    expect(spotify.addToQueue).toHaveBeenCalled();
    expect(controls.like.toggle).toHaveBeenCalled();
  });

  it('commits volume and seek once, on release', () => {
    render(<NowPlayingCard />);
    const volume = screen.getByRole('slider', { name: 'Volume' });
    fireEvent.change(volume, { target: { value: '70' } });
    fireEvent.change(volume, { target: { value: '75' } });
    expect(spotify.setVolume).not.toHaveBeenCalled();
    fireEvent.keyUp(volume, { key: 'ArrowRight' });
    expect(spotify.setVolume).toHaveBeenCalledExactlyOnceWith(75);
    const seek = screen.getByRole('slider', { name: 'Seek' });
    expect(seek.getAttribute('aria-valuetext')).toBe('1:05 of 3:07');
    fireEvent.change(seek, { target: { value: '120000' } });
    fireEvent.pointerUp(seek);
    expect(spotify.seek).toHaveBeenCalledWith(120_000);
  });

  it('keeps premium-only controls on a free account, disabled with the reason', () => {
    controls.product = 'free';
    render(<NowPlayingCard />);
    for (const name of ['Shuffle', 'Repeat off', 'Add to queue', 'Playback devices']) {
      const button = screen.getByRole('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.getAttribute('title')).toBe('Needs Spotify Premium');
      fireEvent.click(button);
    }
    const volume = screen.getByRole('slider', { name: 'Volume' });
    expect(volume.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(volume, { target: { value: '90' } });
    fireEvent.keyUp(volume, { key: 'ArrowRight' });
    expect(spotify.setVolume).not.toHaveBeenCalled();
    expect(spotify.setShuffle).not.toHaveBeenCalled();
    expect(screen.getByText(/Needs Spotify Premium for volume/)).toBeTruthy();
    // Liking is not a Premium feature.
    expect(screen.getByRole('button', { name: 'Save to Liked Songs' }).getAttribute('aria-disabled')).toBe('false');
  });

  it('asks to reconnect when liking lacks its scope, through the Settings event', () => {
    controls.like.needsReconnect = true;
    const opened = vi.fn();
    document.addEventListener('open-settings-spotify', opened);
    render(<NowPlayingCard />);
    expect(screen.queryByRole('button', { name: /Liked Songs/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect to enable' }));
    expect(opened).toHaveBeenCalled();
    document.removeEventListener('open-settings-spotify', opened);
  });

  it('lists devices, marks the active one, transfers on click and disables restricted ones', () => {
    controls.devices.devices = [
      dev({ id: 'a', name: 'Phone', isActive: true }),
      dev({ id: 'b', name: 'Kitchen' }),
      dev({ id: 'c', name: 'Locked TV', isRestricted: true }),
    ];
    render(<NowPlayingCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Playback devices' }));
    expect(screen.getByRole('button', { name: /Phone/ }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByText('Playing here')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Locked TV/ }));
    expect(spotify.transfer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Kitchen/ }));
    expect(spotify.transfer).toHaveBeenCalledWith(expect.objectContaining({ id: 'b', name: 'Kitchen' }));
    expect(screen.queryByRole('group', { name: 'Playback devices' })).toBeNull();
  });

  it('closes the device list on Escape and returns focus to its button', () => {
    render(<NowPlayingCard />);
    const trigger = screen.getByRole('button', { name: 'Playback devices' });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('group', { name: 'Playback devices' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Playback devices' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('says so when there are no devices', () => {
    render(<NowPlayingCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Playback devices' }));
    expect(screen.getByText(/Open Spotify on a device/)).toBeTruthy();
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

  it("never lets the embed grow: it is held at rest, so a tile's size modes cannot swell it over its neighbours", () => {
    access.player = false;
    embed.item = { type: 'playlist', id: 'p' };
    const { container } = render(<SpotifyCorner />);
    expect(container.querySelector('.size-box')?.getAttribute('data-mode')).toBe('rest');
    fireEvent.click(container.querySelector('.size-box')!);
    expect(container.querySelector('.size-box')?.getAttribute('data-mode')).toBe('rest');
  });

  it('is the embed (or nothing) without a sign-in', () => {
    access.source = null;
    render(<SpotifyCorner />);
    expect(card()).toBeNull();
  });
});
