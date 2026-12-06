/** The two ways of reaching Spotify, behind one shape. */
import * as server from './spotify-api';
import type { SpotifyApi } from './spotify-api';
import { deviceTokenSource } from './spotify-device';
import { createSpotifyClient } from './spotify-direct';

/** `device`: signed in on this browser. `server`: linked to the WindoM account. */
export type SpotifySource = 'device' | 'server';

export const deviceSpotify = createSpotifyClient(deviceTokenSource);

export const spotifyFor = (source: SpotifySource): SpotifyApi => (source === 'device' ? deviceSpotify : server);
