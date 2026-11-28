import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookUpPlaylist } from '../spotify-playlist-info';

const fetchMock = vi.fn();
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

beforeEach(() => vi.stubGlobal('fetch', fetchMock.mockReset()));
afterEach(() => vi.unstubAllGlobals());

describe('lookUpPlaylist', () => {
  it('asks Spotify once, without cookies, and keeps only a Spotify cover', async () => {
    fetchMock.mockResolvedValue(reply(200, { title: 'Mix', thumbnail_url: 'https://i.scdn.co/image/a' }));
    expect(await lookUpPlaylist('one')).toEqual({ title: 'Mix', cover: 'https://i.scdn.co/image/a' });
    await lookUpPlaylist('one');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'omit' });
  });

  it.each(['https://evil.example/a.png', 'http://i.scdn.co/a', 'https://scdn.co.evil.example/a', 'x'])(
    'drops the cover %s',
    async (thumbnail_url) => {
      fetchMock.mockResolvedValue(reply(200, { title: 'Mix', thumbnail_url }));
      expect(await lookUpPlaylist(thumbnail_url)).toEqual({ title: 'Mix', cover: null });
    },
  );

  it('reports a removed playlist', async () => {
    fetchMock.mockResolvedValue(reply(404));
    expect(await lookUpPlaylist('two')).toBe('gone');
  });

  it('asks again after a failure that may pass', async () => {
    fetchMock.mockResolvedValueOnce(reply(429)).mockResolvedValue(reply(200, { title: 'Mix' }));
    expect(await lookUpPlaylist('three')).toBe('offline');
    expect(await lookUpPlaylist('three')).toEqual({ title: 'Mix', cover: null });
  });
});
