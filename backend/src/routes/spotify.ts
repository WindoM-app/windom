import type { FastifyInstance } from 'fastify';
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
} from '../controllers/spotify.controller.js';

const security = [{ bearerAuth: [] }];
const errorResponse = { $ref: 'Error#' };
const emptyOk = { type: 'object', properties: { success: { type: 'boolean' } } };
const trackSchema = {
  type: 'object',
  properties: {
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
        summary: 'Get linked Spotify user profile',
        security,
        response: {
          200: {
            type: 'object',
            properties: { connected: { type: 'boolean' } },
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
}
