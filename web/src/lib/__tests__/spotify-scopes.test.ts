import { describe, expect, it } from 'vitest';
import { SPOTIFY_DEVICE_SCOPES } from '../spotify-device';

// The web package cannot import the backend's source, so read its text.
type Fs = { readFileSync(path: URL, encoding: 'utf8'): string };

// Through a variable: Vite rewrites `new URL(..., import.meta.url)` itself.
const HERE = import.meta.url;

async function backendScopes(): Promise<string[]> {
  const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as Fs;
  const source = fs.readFileSync(new URL('../../../../backend/src/types/constants.ts', HERE), 'utf8');
  const list = /export const SPOTIFY_SCOPES = \[([\s\S]*?)\]\.join/.exec(source)?.[1] ?? '';
  return [...list.matchAll(/^\s*'([a-z-]+)',/gm)].map((m) => m[1]);
}

describe('Spotify scopes', () => {
  it('are the same list on the server and on the device', async () => {
    const server = await backendScopes();

    expect(server.length).toBeGreaterThan(5);
    expect([...server].sort()).toEqual(SPOTIFY_DEVICE_SCOPES.split(' ').sort());
  });

  it('include the two the playback controls need', () => {
    expect(SPOTIFY_DEVICE_SCOPES.split(' ')).toEqual(
      expect.arrayContaining(['user-library-modify', 'user-read-private']),
    );
  });
});
