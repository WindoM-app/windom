import { describe, expect, it } from 'vitest';
import { SPOTIFY_DEVICE_SCOPES } from '../spotify-device';

describe('Spotify scopes', () => {
  it('include the two the playback controls need', () => {
    expect(SPOTIFY_DEVICE_SCOPES.split(' ')).toEqual(
      expect.arrayContaining(['user-library-modify', 'user-read-private']),
    );
  });
});
