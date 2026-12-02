import { describe, it, expect } from 'vitest';
import fixture from '../__fixtures__/spotify-library.json';
import { fromAlbum, fromPlaylist, likedSummary } from '../spotify-direct';

// The backend maps the same responses with its own copy of these functions
// (backend/src/services/spotify.service.ts), tested against this same fixture.
describe('Spotify library mapping (shared fixture)', () => {
  it.each(fixture.playlists)('playlist %#', ({ raw, expected }) => {
    expect(fromPlaylist(raw as never)).toEqual(expected);
  });
  it.each(fixture.albums)('album %#', ({ raw, expected }) => {
    expect(fromAlbum(raw as never)).toEqual(expected);
  });
  it.each(fixture.liked)('liked %#', ({ raw, userId, expected }) => {
    expect(likedSummary(raw as never, userId)).toEqual(expected);
  });
});
