/**
 * Playing inside WindoM (#576): starts the hidden player document and points
 * Spotify at it. Chrome closes that document after about 30 seconds of silence,
 * so playing again may have to recreate it and return to the saved position.
 */
import { localStore } from './chrome-storage';
import type { SpotifyResult } from './spotify-api';
import { deviceTokenSource } from './spotify-device';
import type { SpotifyClient } from './spotify-direct';
import {
  SPOTIFY_OFFSCREEN_PATH,
  SPOTIFY_PLAYER_MESSAGE,
  SPOTIFY_PLAYER_NAME,
  SPOTIFY_RESUME_KEY,
  parseResume,
  type SpotifyPlayerError,
  type SpotifyPlayerStatus,
  type SpotifyResume,
} from './spotify-player-protocol';

const POLL_MS = 300;
const START_ATTEMPTS = 50;
/** A new device can take a moment to be known to the Web API. */
const COMMAND_ATTEMPTS = 6;
const COMMAND_RETRY_MS = 500;

const FAILURE_FOR_ERROR = {
  initialization: 'PLAYER_UNAVAILABLE',
  authentication: 'RECONNECT_REQUIRED',
  account: 'PREMIUM_REQUIRED',
} as const satisfies Record<SpotifyPlayerError, string>;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const unavailable = { ok: false as const, failure: 'PLAYER_UNAVAILABLE' as const };

const offscreen = () => (typeof chrome === 'undefined' ? undefined : chrome.offscreen);

async function hasPlayer(): Promise<boolean> {
  return (await offscreen()?.hasDocument()) === true;
}

export async function closePlayer(): Promise<void> {
  try {
    if (await hasPlayer()) await chrome.offscreen.closeDocument();
  } catch {
    // Closed by Chrome or by another tab in the meantime.
  }
}

/** The player's Spotify device ID, starting the player if it is not running. */
export async function ensurePlayer(): Promise<SpotifyResult<string>> {
  if (!offscreen()) return unavailable;
  try {
    if (!(await hasPlayer())) {
      await chrome.offscreen.createDocument({
        url: SPOTIFY_OFFSCREEN_PATH,
        reasons: ['AUDIO_PLAYBACK' as chrome.offscreen.Reason],
        justification: 'Plays Spotify music for the signed-in user, also after the new tab is closed.',
      });
    }
  } catch {
    // Another tab may have created it first; only one may exist.
    if (!(await hasPlayer())) return unavailable;
  }
  for (let attempt = 0; attempt < START_ATTEMPTS; attempt += 1) {
    const status = (await chrome.runtime
      .sendMessage({ type: SPOTIFY_PLAYER_MESSAGE.status })
      .catch(() => null)) as SpotifyPlayerStatus | null;
    if (status?.deviceId) return { ok: true, data: status.deviceId };
    if (status?.error) {
      await closePlayer();
      return { ok: false, failure: FAILURE_FOR_ERROR[status.error] };
    }
    await sleep(POLL_MS);
  }
  await closePlayer();
  return unavailable;
}

async function whileDeviceAppears(command: () => Promise<SpotifyResult<null>>): Promise<SpotifyResult<null>> {
  let result = await command();
  for (let attempt = 1; attempt < COMMAND_ATTEMPTS && !result.ok && result.failure === 'NO_DEVICE'; attempt += 1) {
    await sleep(COMMAND_RETRY_MS);
    result = await command();
  }
  return result;
}

async function resumeOn(client: SpotifyClient, deviceId: string, resume: SpotifyResume) {
  const { trackUri, contextUri, positionMs } = resume;
  if (contextUri) {
    const inContext = await whileDeviceAppears(() =>
      client.startOn(deviceId, { context_uri: contextUri, offset: { uri: trackUri }, position_ms: positionMs }),
    );
    // Spotify takes no offset in some contexts, such as an artist's.
    if (inContext.ok || inContext.failure !== 'API_ERROR') return inContext;
  }
  return whileDeviceAppears(() => client.startOn(deviceId, { uris: [trackUri], position_ms: positionMs }));
}

/** Move playback into WindoM, or start it there. */
export async function playHere(client: SpotifyClient): Promise<SpotifyResult<null>> {
  const player = await ensurePlayer();
  if (!player.ok) return player;
  const deviceId = player.data;

  const state = await client.playerState();
  if (!state.ok) return state;
  const current = state.data;
  const resume = parseResume(await localStore.get<unknown>(SPOTIFY_RESUME_KEY, null));
  // The saved position wins only when Spotify has nothing newer from another device.
  const ours =
    !current?.is_playing &&
    resume !== null &&
    (!current?.item || current.item.uri === resume.trackUri || current.device?.name === SPOTIFY_PLAYER_NAME);

  if (ours) return resumeOn(client, deviceId, resume);

  const moved = await whileDeviceAppears(() => client.transferTo(deviceId));
  if (moved.ok || current?.item || (moved.failure !== 'NO_DEVICE' && moved.failure !== 'API_ERROR')) return moved;
  // Nothing to take over: start the user's top tracks.
  const top = await client.fetchTopTracks(20);
  const uris = top.ok ? top.data.map((t) => uriFromUrl(t.url)).filter((uri) => uri !== null) : [];
  return uris.length ? whileDeviceAppears(() => client.startOn(deviceId, { uris })) : moved;
}

function uriFromUrl(url: string): string | null {
  const match = /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]+)/.exec(url);
  return match ? `spotify:track:${match[1]}` : null;
}

/** Start a playlist, album or other collection inside WindoM. */
export async function playInWindom(client: SpotifyClient, contextUri: string): Promise<SpotifyResult<null>> {
  const player = await ensurePlayer();
  if (!player.ok) return player;
  return whileDeviceAppears(() => client.startOn(player.data, { context_uri: contextUri }));
}

/**
 * Play, with the player enabled: resume on the device that is in use, and
 * otherwise play inside WindoM.
 */
export async function playOrPlayHere(client: SpotifyClient): Promise<SpotifyResult<null>> {
  const state = await client.playerState();
  if (!state.ok) return state;
  const device = state.data?.device;
  const closedPlayer = device?.name === SPOTIFY_PLAYER_NAME && !(await hasPlayer());
  if (device?.id && !device.is_restricted && !closedPlayer) {
    const result = await client.sendPlaybackCommand('play');
    if (result.ok || result.failure !== 'NO_DEVICE') return result;
  }
  return playHere(client);
}

/** Disconnecting this device: the player stops first, then everything saved goes. */
export async function removeDeviceSpotify(): Promise<void> {
  await closePlayer();
  await deviceTokenSource.disconnect();
}
