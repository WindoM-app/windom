import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { saveEmbedItem, removeEmbedItem, playInWindom, access, lookUp } = vi.hoisted(() => ({
  saveEmbedItem: vi.fn(),
  removeEmbedItem: vi.fn(),
  playInWindom: vi.fn(),
  access: { source: null as null | 'device', player: false },
  lookUp: vi.fn(),
}));
vi.mock('../../../lib/spotify-embed', () => ({ saveEmbedItem, removeEmbedItem }));
vi.mock('../../../lib/spotify-player', () => ({ playInWindom }));
vi.mock('../../../lib/spotify-playlist-info', () => ({ lookUpPlaylist: lookUp }));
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

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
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
});
