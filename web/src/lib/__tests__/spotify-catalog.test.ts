import { describe, expect, it } from 'vitest';
import { MUSIC_CATEGORIES } from '../spotify-catalog';

describe('the built-in music library', () => {
  it('has between 12 and 20 kinds of music, each named once', () => {
    expect(MUSIC_CATEGORIES.length).toBeGreaterThanOrEqual(12);
    expect(MUSIC_CATEGORIES.length).toBeLessThanOrEqual(20);
    expect(new Set(MUSIC_CATEGORIES.map((c) => c.id)).size).toBe(MUSIC_CATEGORIES.length);
  });

  it.each(MUSIC_CATEGORIES)('$label holds distinct Spotify IDs', ({ playlists }) => {
    expect(playlists.length).toBeGreaterThanOrEqual(16);
    expect(new Set(playlists).size).toBe(playlists.length);
    for (const id of playlists) expect(id).toMatch(/^[A-Za-z0-9]{22}$/);
  });
});
