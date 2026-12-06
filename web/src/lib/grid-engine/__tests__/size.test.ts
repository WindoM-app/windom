import { describe, expect, it } from 'vitest';
import { aspectOf, sizeClass } from '../size';

describe('sizeClass', () => {
  it.each([
    [1, 1, 'xs'],
    [2, 1, 'xs'],
    [1, 3, 's'],
    [3, 2, 's'],
    [3, 3, 'm'],
    [5, 4, 'm'],
    [6, 4, 'l'],
    [8, 8, 'l'],
    [9, 8, 'xl'],
    [32, 18, 'xl'],
  ])('%i x %i is %s', (w, h, expected) => {
    expect(sizeClass(w, h)).toBe(expected);
  });

  it('is the same for a tile and its turned copy', () => {
    for (let w = 1; w <= 12; w++) for (let h = 1; h <= 12; h++) expect(sizeClass(w, h)).toBe(sizeClass(h, w));
  });
});

describe('aspectOf', () => {
  it('names the long side', () => {
    expect(aspectOf(4, 2)).toBe('wide');
    expect(aspectOf(2, 4)).toBe('tall');
    expect(aspectOf(3, 3)).toBe('square');
  });
});
