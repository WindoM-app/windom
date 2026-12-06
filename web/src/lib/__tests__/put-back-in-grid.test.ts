import { describe, expect, it } from 'vitest';
import { putBackInGrid, type GridItem } from '../dashboard-grid';
import { overlaps } from '../grid-engine/layers';

const COLS = 64;
const ROWS = 36;

describe('putBackInGrid', () => {
  const floating: GridItem = { i: 'clock', x: 10, y: 10, w: 12, h: 6, ov: true, z: 2 };

  it('just clears the layer when the tile covers nothing', () => {
    const out = putBackInGrid([floating], 'clock', COLS, ROWS)!;
    expect(out).toEqual([{ i: 'clock', x: 10, y: 10, w: 12, h: 6 }]);
  });

  it('moves a covering tile to a free spot instead of leaving two tiles on the same cells', () => {
    const under: GridItem = { i: 'quote', x: 12, y: 10, w: 12, h: 6 };
    const out = putBackInGrid([floating, under], 'clock', COLS, ROWS)!;
    const clock = out.find((g) => g.i === 'clock')!;
    expect(clock.ov).toBeUndefined();
    expect(clock.z).toBeUndefined();
    expect(overlaps(clock, under)).toBe(false);
    expect({ w: clock.w, h: clock.h }).toEqual({ w: 12, h: 6 });
  });

  it('refuses when there is no room, and when the tile is locked and would have to move', () => {
    const wall: GridItem[] = [{ i: 'quote', x: 0, y: 0, w: COLS, h: ROWS }];
    expect(putBackInGrid([floating, ...wall], 'clock', COLS, ROWS)).toBeNull();
    const under: GridItem = { i: 'quote', x: 12, y: 10, w: 12, h: 6 };
    expect(putBackInGrid([{ ...floating, lk: true }, under], 'clock', COLS, ROWS)).toBeNull();
  });
});
