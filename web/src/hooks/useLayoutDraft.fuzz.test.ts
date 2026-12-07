import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLayoutDraft } from './useLayoutDraft';
import { defaultLayout, gridShape, layoutFor, moveWidget, removeWidget, resizeWidget } from '../lib/dashboard-grid';
import { setLock } from '../lib/grid-engine/groups';

afterEach(() => vi.useRealTimers());

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('useLayoutDraft: random commit and undo sequences', () => {
  const shape = gridShape(1600, 900);
  const start = layoutFor(defaultLayout, shape);

  it('undo restores exactly each earlier draft, in order, and saves what it restored', () => {
    for (let seed = 1; seed <= 25; seed++) {
      vi.useFakeTimers();
      const r = rng(seed);
      const onSave = vi.fn();
      const { result } = renderHook(() => useLayoutDraft(start, onSave));
      const seen = [start];
      for (let n = 0; n < 40; n++) {
        const d = result.current.draft;
        const g = d[Math.floor(r() * d.length)]!;
        const roll = r();
        const next =
          roll < 0.5
            ? moveWidget(
                d,
                g.i,
                { x: g.x + Math.floor(r() * 5) - 2, y: g.y + Math.floor(r() * 5) - 2, w: g.w, h: g.h },
                shape.cols,
                shape.rows,
              )
            : roll < 0.8
              ? resizeWidget(
                  d,
                  g.i,
                  { w: g.w + Math.floor(r() * 5) - 2, h: g.h + Math.floor(r() * 3) - 1 },
                  shape.cols,
                  shape.rows,
                )
              : roll < 0.9
                ? setLock(d, [g.i], r() < 0.5)
                : removeWidget(d, g.i);
        act(() => result.current.commit(next, 'x'));
        // A refusal changes nothing and adds no undo step.
        if (next) seen.push(next);
      }
      while (seen.length > 1) {
        seen.pop();
        act(() => result.current.undo());
        expect(result.current.draft, `seed ${seed}`).toEqual(seen[seen.length - 1]);
      }
      expect(result.current.canUndo).toBe(false);
      act(() => void vi.runAllTimers());
      expect(onSave).toHaveBeenLastCalledWith(start, expect.any(Set));
      vi.useRealTimers();
    }
  });

  it('keeps the last 50 steps and no more', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useLayoutDraft(start, vi.fn()));
    const clock = start.find((g) => g.i === 'quote')!;
    const states = [start];
    for (let n = 1; n <= 60; n++) {
      const next = start.map((g) =>
        g.i === 'quote' ? { ...g, x: clock.x + (n % 2), y: clock.y + (Math.floor(n / 2) % 3) } : g,
      );
      act(() => result.current.commit(next, 'x'));
      states.push(next);
    }
    for (let n = 0; n < 50; n++) act(() => result.current.undo());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.draft).toEqual(states[10]);
    act(() => result.current.undo());
    expect(result.current.draft).toEqual(states[10]);
  });
});
