import { z } from 'zod';
import type { FastifyRequest, FastifyReply } from 'fastify';
import * as spotifyService from '../services/spotify.service.js';
import type { PlaybackCommand, PlayerAction } from '../services/spotify.service.js';
import { SPOTIFY_CONTEXT_URI, SPOTIFY_ITEM_URI } from '../types/constants.js';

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

/** Sends the failure; a 429 says how many seconds Spotify asked us to wait, as a header and in the body. */
function sendSpotifyError(error: spotifyService.SpotifyError, reply: FastifyReply, retryAfter?: number): void {
  const { status, ...body } = ERROR_REPLIES[error] ?? API_ERROR;
  if (status === 429 && retryAfter) reply.header('Retry-After', String(retryAfter));
  void reply
    .status(status)
    .send({ statusCode: status, ...body, ...(status === 429 && retryAfter ? { retryAfter } : {}) });
}

export async function getNowPlayingController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const result = await spotifyService.getNowPlaying(req.user.sub);
  if (!result.ok) {
    sendSpotifyError(result.error, reply, result.retryAfter);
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
    sendSpotifyError(result.error, reply, result.retryAfter);
    return;
  }
  reply.header('Cache-Control', 'private, max-age=300');
  void reply.send({ tracks: result.data });
}

const playBodySchema = z
  .object({ contextUri: z.string().regex(SPOTIFY_CONTEXT_URI).optional() })
  .strict()
  .optional()
  .nullable();

/** Factory: returns a Fastify handler for the given playback command. */
function playbackCommandController(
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
      sendSpotifyError(result.error, reply, result.retryAfter);
      return;
    }
    void reply.status(204).send();
  };
}

export const playController = playbackCommandController('play');
export const pauseController = playbackCommandController('pause');
export const nextController = playbackCommandController('next');
export const previousController = playbackCommandController('previous');

// GET /spotify/me - connection status and the plan ('unknown' when Spotify will not say)
export async function getSpotifyMeController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const result = await spotifyService.getProduct(req.user.sub);
  if (!result.ok && result.error === 'NOT_CONNECTED') {
    void reply.status(404).send({ statusCode: 404, error: 'Not Found', message: 'Spotify not connected' });
    return;
  }
  void reply.send({ connected: true, product: result.ok ? result.data : 'unknown' });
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
      sendSpotifyError(result.error, reply, result.retryAfter);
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
    sendSpotifyError(result.error, reply, result.retryAfter);
    return;
  }
  reply.header('Cache-Control', 'private, max-age=60');
  void reply.send(result.data);
}

const badBody = (reply: FastifyReply, message: string): void => {
  void reply.status(400).send({ statusCode: 400, error: 'Bad Request', message });
};

/** A route for one player command: validate the body, run it, answer 204 or the mapped failure. */
function actionController<S extends z.ZodType>(
  schema: S,
  message: string,
  run: (userId: string, body: z.infer<S>) => Promise<spotifyService.SpotifyResult<void>>,
): (req: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (req, reply) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return badBody(reply, message);
    const result = await run(req.user.sub, parsed.data);
    if (!result.ok) return sendSpotifyError(result.error, reply, result.retryAfter);
    void reply.status(204).send();
  };
}

const player =
  <B>(build: (body: B) => PlayerAction) =>
  (userId: string, body: B) =>
    spotifyService.sendPlayerAction(userId, build(body));

export const volumeController = actionController(
  z.object({ percent: z.number().int().min(0).max(100) }).strict(),
  'percent must be a whole number 0–100',
  player((b: { percent: number }) => ({ kind: 'volume', percent: b.percent })),
);
export const seekController = actionController(
  z.object({ ms: z.number().int().min(0).max(86_400_000) }).strict(),
  'ms must be a whole number of milliseconds',
  player((b: { ms: number }) => ({ kind: 'seek', ms: b.ms })),
);
export const shuffleController = actionController(
  z.object({ on: z.boolean() }).strict(),
  'on must be true or false',
  player((b: { on: boolean }) => ({ kind: 'shuffle', on: b.on })),
);
export const repeatController = actionController(
  z.object({ mode: z.enum(['off', 'track', 'context']) }).strict(),
  'mode must be off, track or context',
  player((b: { mode: 'off' | 'track' | 'context' }) => ({ kind: 'repeat', mode: b.mode })),
);
export const transferController = actionController(
  z.object({ deviceId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), play: z.boolean().optional() }).strict(),
  'deviceId must be a Spotify device id; play must be true or false',
  player((b: { deviceId: string; play?: boolean }) => ({ kind: 'transfer', deviceId: b.deviceId, play: b.play })),
);
export const queueController = actionController(
  z.object({ uri: z.string().regex(SPOTIFY_ITEM_URI) }).strict(),
  'uri must be a Spotify track or episode URI',
  player((b: { uri: string }) => ({ kind: 'queue', uri: b.uri })),
);
export const likeController = actionController(
  z.object({ id: z.string().regex(/^[A-Za-z0-9]{22}$/), on: z.boolean() }).strict(),
  'id must be a Spotify track id; on must be true or false',
  (userId, b) => spotifyService.setTrackLiked(userId, b.id, b.on),
);

/** A read that answers JSON, never cached by the browser for long. */
function sendRead<T>(
  reply: FastifyReply,
  result: spotifyService.SpotifyResult<T>,
  wrap: (data: T) => unknown,
  cache: string,
): void {
  if (!result.ok) return sendSpotifyError(result.error, reply, result.retryAfter);
  reply.header('Cache-Control', cache);
  void reply.send(wrap(result.data));
}

export async function devicesController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  return sendRead(reply, await spotifyService.getDevices(req.user.sub), (devices) => ({ devices }), 'no-store');
}

export async function queueReadController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  return sendRead(reply, await spotifyService.getQueue(req.user.sub), (queue) => ({ queue }), 'no-store');
}

const likedStateQuerySchema = z.object({
  ids: z
    .string()
    .transform((v) => v.split(','))
    .pipe(
      z
        .array(z.string().regex(/^[A-Za-z0-9]{22}$/))
        .min(1)
        .max(50),
    ),
});

export async function likedStateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = likedStateQuerySchema.safeParse(req.query);
  if (!parsed.success) return badBody(reply, 'ids must be 1–50 comma-separated Spotify track ids');
  return sendRead(
    reply,
    await spotifyService.getLikedState(req.user.sub, parsed.data.ids),
    (liked) => ({ liked }),
    'private, max-age=30',
  );
}
