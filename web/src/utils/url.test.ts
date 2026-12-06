import { describe, expect, it } from 'vitest';
import { checkLinkUrl, getFaviconUrl, isValidUrl, toDestination } from './url';

describe('toDestination', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['  example.com/a ', 'https://example.com/a'],
    ['localhost:3000', 'http://localhost:3000'],
    ['localhost:3000/app?x=1', 'http://localhost:3000/app?x=1'],
    ['myhost:8080', 'http://myhost:8080'],
    ['example.com:8443', 'http://example.com:8443'],
    ['https://example.com', 'https://example.com'],
    ['HTTP://example.com', 'HTTP://example.com'],
  ])('%s -> %s', (typed, expected) => expect(toDestination(typed)).toBe(expected));

  it.each(['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://example.com'])(
    'keeps %s as typed so it stays rejected',
    (typed) => {
      expect(toDestination(typed)).toBe(typed);
      expect(checkLinkUrl(typed).ok).toBe(false);
    },
  );
});

describe('checkLinkUrl', () => {
  it('accepts a bare host and returns the normalised address', () => {
    expect(checkLinkUrl('localhost:3000')).toEqual({ ok: true, url: 'http://localhost:3000' });
    expect(checkLinkUrl('example.com')).toEqual({ ok: true, url: 'https://example.com' });
  });
  it('says what is wrong', () => {
    expect(checkLinkUrl('').ok).toBe(false);
    const bad = checkLinkUrl('not a url');
    expect(!bad.ok && bad.error).toMatch(/web address/i);
    const scheme = checkLinkUrl('javascript:alert(1)');
    expect(!scheme.ok && scheme.error).toMatch(/HTTP or HTTPS/);
    const long = checkLinkUrl('https://example.com/' + 'a'.repeat(600));
    expect(!long.ok && long.error).toMatch(/too long/i);
  });
});

describe('getFaviconUrl', () => {
  it('makes no third-party address unless site icons are switched on', () => {
    expect(getFaviconUrl('https://github.com')).toBe('');
    expect(getFaviconUrl('https://github.com', false)).toBe('');
    expect(getFaviconUrl('https://github.com', true)).toContain('github.com');
  });
});

describe('quick-link URL policy', () => {
  it.each([
    'https://example.com',
    'http://localhost:8080/path?q=1#top',
    'HTTPS://example.com',
    'https://例え.jp',
    'http://[::1]:8080',
    ' https://example.com ',
  ])('accepts HTTP(S) URL %s', (url) => expect(isValidUrl(url)).toBe(true));

  it.each([
    '',
    'https://',
    'example.com',
    '//example.com',
    '/path',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,test',
    'file:///tmp/test',
    'chrome://settings',
    'chrome-extension://id/page',
    'ftp://example.com',
    'mailto:a@b.com',
    'https://example.com:99999',
    'https://example.com/' + 'a'.repeat(2048),
  ])('rejects unsupported URL %s', (url) => expect(isValidUrl(url)).toBe(false));
});
