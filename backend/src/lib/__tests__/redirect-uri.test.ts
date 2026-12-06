import { describe, expect, it } from 'vitest';
import { isAllowedRedirectUri, WEB_SIGNIN_REDIRECT_URIS } from '../request.js';

describe('isAllowedRedirectUri', () => {
  const ext = 'https://abc.chromiumapp.org/';

  it('accepts the website sign-in page only when it is in the extra list', () => {
    expect(isAllowedRedirectUri('https://windom.app/signin', undefined, ext, WEB_SIGNIN_REDIRECT_URIS)).toBe(true);
    expect(isAllowedRedirectUri('https://windom.app/signin', undefined, ext)).toBe(false);
  });

  it('is an exact match: no other path, host, scheme, query or lookalike passes', () => {
    for (const uri of [
      'https://windom.app/signin/',
      'https://windom.app/signin?x=1',
      'https://windom.app/',
      'https://www.windom.app/signin',
      'http://windom.app/signin',
      'https://windom.app.evil.com/signin',
      'https://evil.com/https://windom.app/signin',
    ])
      expect(isAllowedRedirectUri(uri, undefined, ext, WEB_SIGNIN_REDIRECT_URIS)).toBe(false);
  });

  it('still allows the pinned extension and the configured URI', () => {
    expect(isAllowedRedirectUri('https://abc.chromiumapp.org/cb', undefined, ext, WEB_SIGNIN_REDIRECT_URIS)).toBe(true);
    expect(isAllowedRedirectUri('https://x.chromiumapp.org/cb', undefined, ext, WEB_SIGNIN_REDIRECT_URIS)).toBe(false);
    expect(isAllowedRedirectUri('https://cfg.example/cb', 'https://cfg.example/cb')).toBe(true);
  });
});
