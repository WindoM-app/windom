import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { fromAlbum, fromPlaylist, likedSummary } from '../spotify.service.js';

// The extension maps the same responses with its own copy of these functions
// (web/src/lib/spotify-direct.ts). One fixture holds both to the same answers.
interface Case {
  raw: unknown;
  expected: unknown;
  userId?: string;
}
const fixture = JSON.parse(
  readFileSync(new URL('../../../../web/src/lib/__fixtures__/spotify-library.json', import.meta.url), 'utf8'),
) as { playlists: Case[]; albums: Case[]; liked: Case[] };

describe('Spotify library mapping (shared fixture)', () => {
  it.each(fixture.playlists)('playlist %#', ({ raw, expected }) => {
    expect(fromPlaylist(raw as never)).toEqual(expected);
  });
  it.each(fixture.albums)('album %#', ({ raw, expected }) => {
    expect(fromAlbum(raw as never)).toEqual(expected);
  });
  it.each(fixture.liked)('liked %#', ({ raw, userId, expected }) => {
    expect(likedSummary(raw as never, userId!)).toEqual(expected);
  });
});
