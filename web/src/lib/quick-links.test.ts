import { describe, expect, it } from 'vitest';
import { describePosition, moveItem } from './quick-links';

describe('moveItem', () => {
  it('moves forwards and backwards', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });
  it('clamps the target and ignores a bad source', () => {
    expect(moveItem(['a', 'b', 'c'], 1, 99)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 1, -4)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('returns a copy', () => {
    const items = ['a', 'b'];
    expect(moveItem(items, 0, 0)).not.toBe(items);
  });
});

it('describes a position one-based', () => {
  expect(describePosition('Mail', 0, 4)).toBe('Mail, position 1 of 4');
});
