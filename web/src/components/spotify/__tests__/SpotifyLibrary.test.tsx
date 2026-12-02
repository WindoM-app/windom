import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { saveEmbedItem, removeEmbedItem, playInWindom, access, lookUp } = vi.hoisted(() => ({
  saveEmbedItem: vi.fn(),
  removeEmbedItem: vi.fn(),
  playInWindom: vi.fn(),
  access: { source: null as null | 'device', player: false },
  lookUp: vi.fn(),
}));
const { client } = vi.hoisted(() => ({
  client: { fetchLiked: vi.fn(), fetchMyShelf: vi.fn(), playContext: vi.fn() },
}));
vi.mock('../../../lib/spotify-source', () => ({ deviceSpotify: client, spotifyFor: () => client }));
vi.mock('../../../lib/spotify-embed', () => ({ saveEmbedItem, removeEmbedItem }));
vi.mock('../../../lib/spotify-player', () => ({ playInWindom }));
vi.mock('../../../lib/spotify-playlist-info', () => ({ lookUpPlaylist: lookUp }));
vi.mock('../../../hooks/useLiquidGlass', () => ({
  useLiquidGlass: () => ({ current: null }),
  remeasureGlass: vi.fn(),
}));
vi.mock('../../../hooks/useSpotifyAccess', () => ({ useSpotifyAccess: () => access }));
vi.mock('../../../lib/spotify-catalog', () => ({
  MUSIC_CATEGORIES: [
    { id: 'pop', label: 'Pop', playlists: Array.from({ length: 30 }, (_, i) => `pop${i}`) },
    { id: 'jazz', label: 'Jazz', playlists: ['jazz0', 'removed'] },
  ],
}));

import { SpotifyLibraryDialog } from '../SpotifyLibraryDialog';

const flush = () => act(async () => {});
const onClose = vi.fn();
let reduced = false;

beforeEach(() => {
  // jsdom has neither; close() fires its event asynchronously, as browsers do.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    setTimeout(() => this.dispatchEvent(new Event('close')));
  };
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') && reduced, media: query }));
  reduced = false;
  access.source = null;
  access.player = false;
  lookUp.mockImplementation(async (id: string) => (id === 'removed' ? 'gone' : { title: `Name ${id}`, cover: null }));
  playInWindom.mockResolvedValue({ ok: true, data: null });
});

async function open() {
  render(<SpotifyLibraryDialog onClose={onClose} />);
  await flush();
}
const click = async (name: RegExp | string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await flush();
};

describe('music library', () => {
  it('shows a page at a time, and more on request', async () => {
    await open();
    expect(screen.getAllByRole('listitem')).toHaveLength(24);
    await click('Show more (6 left)');
    expect(screen.getAllByRole('listitem')).toHaveLength(30);
  });

  it('changes the kind of music, and leaves out playlists Spotify removed', async () => {
    await open();
    await click('Jazz');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Name jazz0')).toBeTruthy();
  });

  it("uses Spotify's player when playback inside WindoM is off", async () => {
    await open();
    await click('Name pop1');
    expect(saveEmbedItem).toHaveBeenCalledWith({ type: 'playlist', id: 'pop1' });
    expect(playInWindom).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog').hasAttribute('data-closing')).toBe(true);
    fireEvent.transitionEnd(screen.getByRole('dialog'), { propertyName: 'opacity' });
    expect(onClose).toHaveBeenCalled();
  });

  it('plays inside WindoM when that is on, and removes the corner player', async () => {
    access.source = 'device';
    access.player = true;
    await open();
    await click('Name pop1');
    expect(playInWindom).toHaveBeenCalledWith(expect.anything(), 'spotify:playlist:pop1');
    expect(removeEmbedItem).toHaveBeenCalled();
    expect(saveEmbedItem).not.toHaveBeenCalled();
  });

  it("says why it could not play, and offers Spotify's player instead", async () => {
    access.source = 'device';
    access.player = true;
    playInWindom.mockResolvedValue({ ok: false, failure: 'PREMIUM_REQUIRED' });
    await open();
    await click('Name pop1');
    expect(screen.getByRole('alert').textContent).toContain('Premium');
    expect(onClose).not.toHaveBeenCalled();
    await click("Use Spotify's player");
    expect(saveEmbedItem).toHaveBeenCalledWith({ type: 'playlist', id: 'pop1' });
  });

  describe('closing', () => {
    const dialog = () => screen.getByRole('dialog') as HTMLDialogElement;

    it('stays open through the exit, then closes and tells its parent', async () => {
      await open();
      const pane = dialog();
      await click('Close music');
      expect(pane.hasAttribute('data-closing')).toBe(true);
      expect(pane.open).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      // A child's transition and a different property do not end it.
      fireEvent.transitionEnd(screen.getByText('Music'), { propertyName: 'opacity' });
      fireEvent.transitionEnd(pane, { propertyName: 'translate' });
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.transitionEnd(pane, { propertyName: 'opacity' });
      expect(pane.open).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
      // The close event that follows close() does not report it twice.
      await act(async () => new Promise((r) => setTimeout(r)));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('animates Escape instead of letting the browser close at once', async () => {
      await open();
      const cancel = new Event('cancel', { cancelable: true });
      act(() => void dialog().dispatchEvent(cancel));
      expect(cancel.defaultPrevented).toBe(true);
      expect(dialog().hasAttribute('data-closing')).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.transitionEnd(dialog(), { propertyName: 'opacity' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('animates a press on the backdrop, but not one inside the pane', async () => {
      await open();
      fireEvent.click(screen.getByText('Music'));
      expect(dialog().hasAttribute('data-closing')).toBe(false);
      fireEvent.click(dialog());
      expect(dialog().hasAttribute('data-closing')).toBe(true);
      fireEvent.transitionEnd(dialog(), { propertyName: 'opacity' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes after the exit duration when no transitionend arrives', async () => {
      vi.useFakeTimers();
      try {
        await open();
        await click('Close music');
        act(() => vi.advanceTimersByTime(330));
        expect(onClose).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(20));
        expect(onClose).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('waits only for the short fade under reduced motion', async () => {
      reduced = true;
      vi.useFakeTimers();
      try {
        await open();
        await click('Close music');
        act(() => vi.advanceTimersByTime(240));
        expect(onClose).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(20));
        expect(onClose).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('closes at once when the browser has already closed it', async () => {
      await open();
      const pane = dialog();
      act(() => {
        pane.open = false;
        pane.dispatchEvent(new Event('close'));
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});

describe('your music', () => {
  const item = (n: number) => ({
    id: `p${n}`,
    uri: `spotify:playlist:p${n}`,
    name: `Mine ${n}`,
    image: null,
    by: 'Me',
    tracks: n,
  });

  beforeEach(() => {
    access.source = 'device';
    client.fetchLiked.mockResolvedValue({
      ok: true,
      data: { uri: 'spotify:user:me:collection', total: 42, image: null },
    });
    client.fetchMyShelf.mockImplementation(async (shelf: string, offset: number) =>
      shelf === 'playlists'
        ? { ok: true, data: { items: [item(offset + 1)], next: offset === 0 ? 1 : null, total: 2 } }
        : { ok: true, data: { items: [], next: null, total: 0 } },
    );
    client.playContext.mockResolvedValue({ ok: true, data: null });
  });

  it('is not offered without a Spotify sign-in', async () => {
    access.source = null;
    await open();
    expect(screen.queryByRole('button', { name: 'Your music' })).toBeNull();
  });

  it('shows Liked Songs, your playlists a page at a time, and saved albums', async () => {
    await open();
    expect(client.fetchMyShelf).not.toHaveBeenCalled();
    await click('Your music');
    expect(screen.getByRole('button', { name: /Liked Songs.*42 songs/ })).toBeTruthy();

    await click('Your playlists');
    expect(screen.getByRole('button', { name: /Mine 1/ })).toBeTruthy();
    await click(/Show more/);
    expect(screen.getByRole('button', { name: /Mine 2/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();

    await click('Saved albums');
    expect(screen.getByText('No saved albums yet.')).toBeTruthy();
  });

  it('plays on the device in use when playback inside WindoM is off', async () => {
    await open();
    await click('Your music');
    await click(/42 songs/);
    expect(client.playContext).toHaveBeenCalledWith('spotify:user:me:collection');
    expect(playInWindom).not.toHaveBeenCalled();
  });

  it('plays inside WindoM when that is on', async () => {
    access.player = true;
    await open();
    await click('Your music');
    await click(/42 songs/);
    expect(playInWindom).toHaveBeenCalledWith(client, 'spotify:user:me:collection');
    expect(removeEmbedItem).toHaveBeenCalled();
  });

  it('says why it could not play', async () => {
    client.playContext.mockResolvedValue({ ok: false, failure: 'NO_DEVICE' });
    await open();
    await click('Your music');
    await click(/42 songs/);
    expect(screen.getByRole('alert').textContent).toContain('Open Spotify on a device');
  });

  it('asks for a reconnect when the sign-in predates the library scopes', async () => {
    client.fetchLiked.mockResolvedValue({ ok: false, failure: 'SCOPE_MISSING' });
    client.fetchMyShelf.mockResolvedValue({ ok: false, failure: 'SCOPE_MISSING' });
    await open();
    await click('Your music');
    expect(screen.getByText(/Reconnect Spotify once/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reconnect Spotify' })).toBeTruthy();
  });
});
