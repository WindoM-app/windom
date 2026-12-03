import { config } from '../config.js';
import { GOOGLE_AUTH_URL } from '../types/constants.js';

/**
 * Google's consent URL, for sign-in and for linking Calendar/Gmail alike. Always asks for
 * offline access (a refresh token); PKCE is added when the extension sent a challenge.
 */
export function googleAuthUrl(opts: {
  redirectUri: string;
  scope: string;
  state: string;
  prompt: 'select_account' | 'consent';
  codeChallenge?: string;
  codeChallengeMethod?: string;
}): string {
  const params = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: opts.scope,
    state: opts.state,
    access_type: 'offline',
    prompt: opts.prompt,
  });
  if (opts.codeChallenge) {
    params.set('code_challenge', opts.codeChallenge);
    params.set('code_challenge_method', opts.codeChallengeMethod ?? 'S256');
  }
  return `${GOOGLE_AUTH_URL}?${params}`;
}
