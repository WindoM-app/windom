import { z } from 'zod';
import type { FastifyRequest, FastifyReply } from 'fastify';
import * as spotifyService from '../services/spotify.service.js';
import type { PlaybackCommand } from '../services/spotify.service.js';
import { SPOTIFY_CONTEXT_URI } from '../types/constants.js';

interface ErrorReply {
  status: number;
  error: string;
  message: string;
  code: string;
}

const RECONNECT: ErrorReply = {
  status: 401,
  error: 'Unauthorized',
  message: 'Spotify access has expired. Reconnect Spotify in Settings.',
  code: 'RECONNECT_REQUIRED',
};

const API_ERROR: ErrorReply = { status: 502, error: 'Bad Gateway', message: 'Spotify API error', code: 'API_ERROR' };

/** What the client is told for each failure. `code` is what it branches on. */
const ERROR_REPLIES: Partial<Record<spotifyService.SpotifyError, ErrorReply>> = {
  NOT_CONNECTED: { status: 404, error: 'Not Found', message: 'Spotify not connected', code: 'NOT_CONNECTED' },
  NO_DEVICE: {
    status: 422,
    error: 'No Active Device',
    message: 'Open Spotify on any device to enable playback control',
    code: 'NO_DEVICE',
  },
  PREMIUM_REQUIRED: {
    status: 403,
    error: 'Forbidden',
    message: 'Spotify Premium is required for playback control',
    code: 'PREMIUM_REQUIRED',
  },
  FORBIDDEN: {
    status: 403,
    error: 'Forbidden',
    message: 'Spotify refused the request. Check that your account is allowed to use your Spotify app.',
    code: 'FORBIDDEN',
  },
  RESTRICTED: {
    status: 409,
    error: 'Conflict',
    message: 'Spotify does not allow that on this device right now',
    code: 'RESTRICTED',
  },
  RATE_LIMITED: {
    status: 429,
    error: 'Too Many Requests',
    message: 'Spotify is rate limiting requests. Try again shortly.',
    code: 'RATE_LIMITED',
  },
  SCOPE_MISSING: {
    status: 403,
    error: 'Forbidden',
    message: 'Reconnect Spotify to let WindoM read your playlists and saved music.',
    code: 'SCOPE_MISSING',
  },
  TOKEN_REFRESH_REVOKED: RECONNECT,
  TOKEN_REFRESH_FAILED: RECONNECT,
};

function sendSpotifyError(error: spotifyService.SpotifyError, reply: FastifyReply): void {
  const { status, ...body } = ERROR_REPLIES[error] ?? API_ERROR;
  void reply.status(status).send({ statusCode: status, ...body });
}

export async function getNowPlayingController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const result = await spotifyService.getNowPlaying(req.user.sub);
  if (!result.ok) {
    sendSpotifyError(result.error, reply);
    return;
  }
  reply.header('Cache-Control', 'no-store');
  void reply.send(result.data);
}

const topTracksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  time_range: z.enum(['short_term', 'medium_term', 'long_term']).default('short_term'),
});

export async function getTopTracksController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = topTracksQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    void reply.status(400).send({
      statusCode: 400,
      error: 'Bad Request',
      message: 'limit must be 1–50; time_range must be short_term, medium_term, or long_term',
    });
    return;
  }
  const result = await spotifyService.getTopTracks(req.user.sub, parsed.data.limit, parsed.data.time_range);
  if (!result.ok) {
    sendSpotifyError(result.error, reply);
    return;
  }
  reply.header('Cache-Control', 'private, max-age=300');
  void reply.send({ tracks: result.data });
}

const commandSchema = z.enum(['play', 'pause', 'next', 'previous']);

const playBodySchema = z
  .object({ contextUri: z.string().regex(SPOTIFY_CONTEXT_URI).optional() })
  .strict()
  .optional()
  .nullable();

/** Factory: returns a Fastify handler for the given playback command. */
export function playbackCommandController(
  command: PlaybackCommand,
): (req: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    let contextUri: string | undefined;
    if (command === 'play') {
      const parsed = playBodySchema.safeParse(req.body);
      if (!parsed.success) {
        void reply.status(400).send({
          statusCode: 400,
          error: 'Bad Request',
          message: 'contextUri must be a Spotify playlist, album or Liked Songs URI',
        });
        return;
      }
      contextUri = parsed.data?.contextUri;
    }
    const result = await spotifyService.sendPlaybackCommand(req.user.sub, command, { contextUri });
    if (!result.ok) {
      sendSpotifyError(result.error, reply);
      return;
    }
    void reply.status(204).send();
  };
}

export const playController = playbackCommandController('play');
export const pauseController = playbackCommandController('pause');
export const nextController = playbackCommandController('next');
export const previousController = playbackCommandController('previous');

// GET /spotify/me - proxy Spotify user profile
export async function getSpotifyMeController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  // Re-use getNowPlaying token path via the service to get account
  // We only need to confirm connectivity; return raw Spotify /me data
  const { sub } = req.user;
  const nowPlayingResult = await spotifyService.getNowPlaying(sub);
  if (!nowPlayingResult.ok && nowPlayingResult.error === 'NOT_CONNECTED') {
    void reply.status(404).send({ statusCode: 404, error: 'Not Found', message: 'Spotify not connected' });
    return;
  }
  // Return minimal connected status (the extension doesn't use full /me data)
  void reply.send({ connected: true });
}

// Validate that a value is a valid playback command
export function parsePlaybackCommand(value: string): PlaybackCommand | null {
  const result = commandSchema.safeParse(value);
  return result.success ? result.data : null;
}

const offsetQuerySchema = z.object({ offset: z.coerce.number().int().min(0).max(10_000).default(0) });

function libraryController(
  load: (userId: string, offset: number) => Promise<Awaited<ReturnType<typeof spotifyService.getMyPlaylists>>>,
): (req: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (req, reply) => {
    const parsed = offsetQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      void reply.status(400).send({ statusCode: 400, error: 'Bad Request', message: 'offset must be 0–10000' });
      return;
    }
    const result = await load(req.user.sub, parsed.data.offset);
    if (!result.ok) {
      sendSpotifyError(result.error, reply);
      return;
    }
    reply.header('Cache-Control', 'private, max-age=60');
    void reply.send(result.data);
  };
}

export const myPlaylistsController = libraryController(spotifyService.getMyPlaylists);
export const myAlbumsController = libraryController(spotifyService.getMyAlbums);

export async function likedController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const result = await spotifyService.getLiked(req.user.sub);
  if (!result.ok) {
    sendSpotifyError(result.error, reply);
    return;
  }
  reply.header('Cache-Control', 'private, max-age=60');
  void reply.send(result.data);
}
