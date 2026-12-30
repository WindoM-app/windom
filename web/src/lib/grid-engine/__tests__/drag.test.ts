import { describe, expect, it } from 'vitest';
import { movedRect, resizedRect, type Edge } from '../drag';

const from = { x: 10, y: 10, w: 8, h: 6 };
const min = { w: 4, h: 3 };

describe('movedRect', () => {
  it('carries the tile and stops at the grid', () => {
    expect(movedRect(from, 2, -3, 64, 36)).toEqual({ x: 12, y: 7, w: 8, h: 6 });
    expect(movedRect(from, -99, 99, 64, 36)).toEqual({ x: 0, y: 30, w: 8, h: 6 });
  });
});

describe('resizedRect', () => {
  const to = (edge: Edge, dx: number, dy: number) => resizedRect(from, edge, dx, dy, min, 64, 36);

  it('moves only the sides that were dragged, in every direction', () => {
    expect(to('e', 2, 5)).toEqual({ x: 10, y: 10, w: 10, h: 6 });
    expect(to('w', -2, 5)).toEqual({ x: 8, y: 10, w: 10, h: 6 });
    expect(to('s', 5, 2)).toEqual({ x: 10, y: 10, w: 8, h: 8 });
    expect(to('n', 5, -2)).toEqual({ x: 10, y: 8, w: 8, h: 8 });
    expect(to('nw', -1, -1)).toEqual({ x: 9, y: 9, w: 9, h: 7 });
    expect(to('ne', 1, -1)).toEqual({ x: 10, y: 9, w: 9, h: 7 });
    expect(to('sw', -1, 1)).toEqual({ x: 9, y: 10, w: 9, h: 7 });
    expect(to('se', 1, 1)).toEqual({ x: 10, y: 10, w: 9, h: 7 });
  });

  it('keeps the far side still at the minimum size and at the edge of the grid', () => {
    expect(to('w', 99, 0)).toEqual({ x: 14, y: 10, w: 4, h: 6 });
    expect(to('n', 0, 99)).toEqual({ x: 10, y: 13, w: 8, h: 3 });
    expect(to('nw', -99, -99)).toEqual({ x: 0, y: 0, w: 18, h: 16 });
    expect(to('se', 99, 99)).toEqual({ x: 10, y: 10, w: 54, h: 26 });
  });
});
