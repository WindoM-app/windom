/** The hidden document that keeps Spotify playing while no new tab is open. */
import { hostSpotifyPlayer } from '../lib/spotify-player-host';
import { SPOTIFY_PLAYER_URL } from '../lib/spotify-player-protocol';

const frame = document.createElement('iframe');
// Spotify's player needs both inside a cross-origin frame.
frame.allow = 'autoplay; encrypted-media';
hostSpotifyPlayer(frame, new URL(SPOTIFY_PLAYER_URL).origin);
frame.src = SPOTIFY_PLAYER_URL;
document.body.append(frame);
