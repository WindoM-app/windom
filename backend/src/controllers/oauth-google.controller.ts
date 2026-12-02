import type { FastifyRequest, FastifyReply } from 'fastify';
import { config } from '../config.js';
import { GOOGLE_AUTH_URL, CALENDAR_SCOPES, GMAIL_SCOPES } from '../types/constants.js';
import * as oauthService from '../services/oauth.service.js';
import { extractSessionMeta, isAllowedRedirectUri } from '../lib/request.js';
import { recordAudit } from '../services/audit.service.js';
import { replyOAuthExchangeError } from '../lib/oauth-exchange.js';
import { acceptLinkExchange } from './oauth-link-exchange.js';

async function handleGoogleOAuthExchange(
  userId: string,
  code: string,
  redirectUri: string,
  reply: FastifyReply,
  codeVerifier?: string,
): Promise<void> {
  const exchangeResult = await oauthService.exchangeGoogleCode(
    code,
    redirectUri,
    config.GOOGLE_CLIENT_ID ?? '',
    config.GOOGLE_CLIENT_SECRET ?? '',
    codeVerifier,
  );

  if (!exchangeResult.ok) {
    replyOAuthExchangeError(reply, exchangeResult, {
      TOKEN_EXCHANGE_FAILED: 'Failed to link Google Calendar. Please try again.',
      USERINFO_FAILED: 'Could not retrieve your Google profile. Please try again.',
    });
    return;
  }

  const { tokens, userInfo } = exchangeResult.data;
  await oauthService.storeOAuthTokens(userId, 'google', {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in,
    scope: tokens.scope,
    providerUserId: userInfo.sub,
  });
  await recordAudit('integration_connected_google', { userId, meta: extractSessionMeta(reply.request) });

  void reply.send({ status: 'linked' });
}

export async function startGoogleOAuthController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { redirectUri, codeChallenge, codeChallengeMethod, features } = req.query as {
    redirectUri?: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
    features?: string;
  };
  // Use expanded scopes when Gmail access is requested so the token covers both
  // services - but only where the server is configured to offer Gmail at all.
  // This is the one line that decides whether a restricted scope reaches
  // Google's consent screen, and with it whether the listing needs a CASA
  // assessment to be publishable. See config.GMAIL_ENABLED.
  const wantsGmail = config.GMAIL_ENABLED && !!features?.includes('gmail');
  const scopeSet = wantsGmail ? GMAIL_SCOPES : CALENDAR_SCOPES;
  const effectiveUri = redirectUri ?? config.GOOGLE_OAUTH_REDIRECT_URI ?? '';

  if (!effectiveUri) {
    void reply.status(500).send({ error: 'No redirect URI configured' });
    return;
  }

  // Validate redirect URI before creating state (fail fast - avoids orphaned state rows)
  if (!isAllowedRedirectUri(effectiveUri, config.GOOGLE_OAUTH_REDIRECT_URI, config.EXTENSION_REDIRECT_BASE)) {
    void reply.status(400).send({
      error: 'Redirect URI not allowed',
      message: 'This extension ID is not registered for Google Calendar. Contact support.',
    });
    return;
  }

  const state = await oauthService.createOAuthState('google', 'link', req.user.sub);
  const params = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: effectiveUri,
    response_type: 'code',
    scope: scopeSet,
    state,
    access_type: 'offline',
    prompt: 'consent',
  });
  if (codeChallenge) {
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', codeChallengeMethod ?? 'S256');
  }

  void reply.send({ authUrl: `${GOOGLE_AUTH_URL}?${params}` });
}

export async function exchangeGoogleOAuthController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const accepted = await acceptLinkExchange(req, reply, 'google', ({ redirectUri }) =>
    isAllowedRedirectUri(redirectUri, config.GOOGLE_OAUTH_REDIRECT_URI, config.EXTENSION_REDIRECT_BASE),
  );
  if (!accepted) return;
  const { code, redirectUri, codeVerifier } = accepted.body;
  await handleGoogleOAuthExchange(req.user.sub, code, redirectUri, reply, codeVerifier);
}
