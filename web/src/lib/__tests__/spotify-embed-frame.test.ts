import { describe, expect, it } from 'vitest';
import { embedFrameFor, embedSrc } from '../spotify-embed';

describe('embedFrameFor', () => {
  it.each([
    [260, 120, 'strip', 80],
    [340, 151, 'strip', 80],
    [340, 152, 'compact', 152],
    [340, 480, 'compact', 152],
    [419, 480, 'compact', 152],
    [420, 351, 'compact', 152],
    [420, 352, 'large', null],
    [700, 480, 'large', null],
    [100, 200, 'compact', 152],
  ])('%ix%i is %s', (w, h, layout, height) => {
    expect(embedFrameFor(w, h)).toEqual({ layout, height });
  });
});

describe('embedSrc', () => {
  const item = { type: 'playlist', id: 'abc' } as const;
  it('adds the theme only for dark', () => {
    expect(embedSrc(item)).toBe('https://open.spotify.com/embed/playlist/abc');
    expect(embedSrc(item, 'cover')).toBe('https://open.spotify.com/embed/playlist/abc');
    expect(embedSrc(item, 'dark')).toBe('https://open.spotify.com/embed/playlist/abc?theme=0');
  });
});
