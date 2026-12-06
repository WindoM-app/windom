import type { FastifyInstance, RouteHandlerMethod } from 'fastify';
import { authenticate } from '../middleware/authenticate.js';
import {
  getSpotifyMeController,
  getNowPlayingController,
  getTopTracksController,
  playController,
  pauseController,
  nextController,
  previousController,
  myPlaylistsController,
  myAlbumsController,
  likedController,
  volumeController,
  seekController,
  shuffleController,
  repeatController,
  transferController,
  queueController,
  likeController,
  devicesController,
  queueReadController,
  likedStateController,
} from '../controllers/spotify.controller.js';

const security = [{ bearerAuth: [] }];
const errorResponse = { $ref: 'Error#' };
const emptyOk = { type: 'object', properties: { success: { type: 'boolean' } } };
const trackSchema = {
  type: 'object',
  properties: {
    id: { type: ['string', 'null'] },
    name: { type: 'string' },
    artist: { type: 'string' },
    album: { type: 'string' },
    albumArt: { type: ['string', 'null'] },
    durationMs: { type: 'integer' },
    url: { type: 'string' },
  },
};

const libraryItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    uri: { type: 'string' },
    name: { type: 'string' },
    image: { type: ['string', 'null'] },
    by: { type: 'string' },
    tracks: { type: ['integer', 'null'] },
  },
};
const libraryPageSchema = {
  type: 'object',
  properties: {
    items: { type: 'array', items: libraryItemSchema },
    next: { type: ['integer', 'null'] },
    total: { type: 'integer' },
  },
};
const offsetQuery = {
  type: 'object',
  properties: { offset: { type: 'integer', minimum: 0, maximum: 10000 } },
};

export function spotifyRoutes(app: FastifyInstance): void {
  app.get(
    '/my/playlists',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: "The user's own and followed playlists, 24 a page - ?offset",
        security,
        querystring: offsetQuery,
        response: { 200: libraryPageSchema, 401: errorResponse, 403: errorResponse },
      },
    },
    myPlaylistsController,
  );

  app.get(
    '/my/albums',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: "The user's saved albums, 24 a page - ?offset",
        security,
        querystring: offsetQuery,
        response: { 200: libraryPageSchema, 401: errorResponse, 403: errorResponse },
      },
    },
    myAlbumsController,
  );

  app.get(
    '/my/liked',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Liked Songs: count, a cover, and the context URI that plays them',
        security,
        response: {
          200: {
            type: 'object',
            properties: { uri: { type: 'string' }, total: { type: 'integer' }, image: { type: ['string', 'null'] } },
          },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    likedController,
  );

  app.get(
    '/me',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Connection status and plan (product: premium | free | unknown)',
        security,
        response: {
          200: {
            type: 'object',
            properties: {
              connected: { type: 'boolean' },
              product: { type: 'string', enum: ['premium', 'free', 'unknown'] },
            },
          },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    getSpotifyMeController,
  );

  app.get(
    '/now-playing',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Get currently playing track',
        security,
        response: {
          200: {
            type: 'object',
            properties: {
              isPlaying: { type: 'boolean' },
              progressMs: { type: 'integer' },
              volume: { type: ['integer', 'null'] },
              shuffle: { type: 'boolean' },
              repeat: { type: 'string', enum: ['off', 'track', 'context'] },
              deviceName: { type: ['string', 'null'] },
              // The serializer drops whatever is not named here.
              track: { ...trackSchema, type: ['object', 'null'] },
            },
          },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    getNowPlayingController,
  );

  app.get(
    '/top-tracks',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Get user top tracks - ?limit (1-50) &time_range (short|medium|long_term)',
        security,
        response: {
          200: {
            type: 'object',
            properties: {
              tracks: {
                type: 'array',
                items: trackSchema,
              },
            },
          },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    getTopTracksController,
  );

  app.post(
    '/play',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Resume playback, or start a playlist/album/Liked Songs with { contextUri }',
        security,
        response: { 200: emptyOk, 401: errorResponse, 403: errorResponse },
      },
    },
    playController,
  );

  app.post(
    '/pause',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Pause playback',
        security,
        response: { 200: emptyOk, 401: errorResponse, 403: errorResponse },
      },
    },
    pauseController,
  );

  app.post(
    '/next',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Skip to next track',
        security,
        response: { 200: emptyOk, 401: errorResponse, 403: errorResponse },
      },
    },
    nextController,
  );

  app.post(
    '/previous',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Skip to previous track',
        security,
        response: { 200: emptyOk, 401: errorResponse, 403: errorResponse },
      },
    },
    previousController,
  );
  const commands: Array<[string, string, RouteHandlerMethod]> = [
    ['/volume', 'Set the volume - { percent 0-100 }', volumeController],
    ['/seek', 'Seek in the current track - { ms }', seekController],
    ['/shuffle', 'Turn shuffle on or off - { on }', shuffleController],
    ['/repeat', 'Set repeat - { mode: off | track | context }', repeatController],
    ['/transfer', 'Move playback to a device - { deviceId, play? }', transferController],
    ['/queue', 'Add a track or episode to the queue - { uri }', queueController],
    ['/like', 'Save or remove a track in the library - { id, on }', likeController],
  ];
  for (const [path, summary, handler] of commands) {
    app.post(
      path,
      {
        preHandler: authenticate,
        schema: {
          tags: ['Spotify'],
          summary,
          security,
          response: { 200: emptyOk, 401: errorResponse, 403: errorResponse },
        },
      },
      handler,
    );
  }

  app.get(
    '/devices',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Devices Spotify can play on',
        security,
        response: {
          200: {
            type: 'object',
            properties: {
              devices: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    type: { type: 'string' },
                    isActive: { type: 'boolean' },
                    volume: { type: ['integer', 'null'] },
                    isRestricted: { type: 'boolean' },
                  },
                },
              },
            },
          },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    devicesController,
  );

  app.get(
    '/queue',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'What plays next (at most 10)',
        security,
        response: {
          200: { type: 'object', properties: { queue: { type: 'array', items: trackSchema } } },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    queueReadController,
  );

  app.get(
    '/liked',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Spotify'],
        summary: 'Which tracks are saved - ?ids=a,b (1-50 track ids)',
        security,
        response: {
          200: { type: 'object', properties: { liked: { type: 'object', additionalProperties: { type: 'boolean' } } } },
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    likedStateController,
  );
}
