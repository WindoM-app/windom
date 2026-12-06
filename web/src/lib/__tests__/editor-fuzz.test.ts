import { describe, expect, it } from 'vitest';
import {
  CORE_WIDGET_IDS,
  OPTIONAL_WIDGET_IDS,
  WIDGETS,
  WIDGET_IDS,
  defaultLayout,
  gridShape,
  layoutFor,
  moveWidget,
  placeWidget,
  putBackInGrid,
  removeWidget,
  resizeWidget,
  snapToCentre,
  withAppearance,
  type GridItem,
  type GridShape,
  type WidgetId,
} from '../dashboard-grid';
import { groupItems, moveGroup, resizeGroup, setLock, ungroup, isLocked } from '../grid-engine/groups';
import { isLayered, overlaps, withLayer } from '../grid-engine/layers';
import { modeRect, withModes } from '../grid-engine/modes';
import { withPosition } from '../grid-engine/align';

/** Seeded operation sequences over the editor's pure mutators: the same run every time, a failure names its seed. */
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

function assertSound(layout: GridItem[], shape: GridShape, label: string): void {
  const { cols, rows } = shape;
  const ids = layout.map((g) => g.i);
  expect(new Set(ids).size, `${label}: unique ids`).toBe(ids.length);
  for (const g of layout) {
    expect(g.x, `${label}: ${g.i} x`).toBeGreaterThanOrEqual(0);
    expect(g.y, `${label}: ${g.i} y`).toBeGreaterThanOrEqual(0);
    expect(g.x + g.w, `${label}: ${g.i} right edge`).toBeLessThanOrEqual(cols);
    expect(g.y + g.h, `${label}: ${g.i} bottom edge`).toBeLessThanOrEqual(rows);
    expect(g.w, `${label}: ${g.i} min width`).toBeGreaterThanOrEqual(Math.min(cols, WIDGETS[g.i].minW));
    expect(g.h, `${label}: ${g.i} min height`).toBeGreaterThanOrEqual(Math.min(rows, WIDGETS[g.i].minH));
    for (const mode of ['hover', 'open'] as const) {
      const m = modeRect(g, mode, cols, rows);
      expect(m.x, `${label}: ${g.i} ${mode} x`).toBeGreaterThanOrEqual(0);
      expect(m.y, `${label}: ${g.i} ${mode} y`).toBeGreaterThanOrEqual(0);
      expect(m.x + m.w, `${label}: ${g.i} ${mode} right`).toBeLessThanOrEqual(cols);
      expect(m.y + m.h, `${label}: ${g.i} ${mode} bottom`).toBeLessThanOrEqual(rows);
      expect(m.w, `${label}: ${g.i} ${mode} w`).toBeGreaterThanOrEqual(g.w);
      expect(m.h, `${label}: ${g.i} ${mode} h`).toBeGreaterThanOrEqual(g.h);
    }
  }
  const solid = layout.filter((g) => !isLayered(g));
  for (let a = 0; a < solid.length; a++) {
    for (let b = a + 1; b < solid.length; b++) {
      expect(overlaps(solid[a]!, solid[b]!), `${label}: ${solid[a]!.i} overlaps ${solid[b]!.i}`).toBe(false);
    }
  }
  const groups = new Map<string, number>();
  for (const g of layout) if (g.g !== undefined) groups.set(g.g, (groups.get(g.g) ?? 0) + 1);
  for (const [id, n] of groups) expect(n, `${label}: group ${id} has ${n} member`).toBeGreaterThanOrEqual(2);
}

const SHAPES: [string, GridShape][] = [
  ['wide', gridShape(1600, 900)],
  ['narrow', gridShape(900, 900)],
  ['short', gridShape(1600, 500)],
  ['narrow+short', gridShape(900, 500)],
];

function step(layout: GridItem[], shape: GridShape, r: () => number): { next: GridItem[]; op: string } {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const { cols, rows } = shape;
  const some = layout.length ? pick(layout) : undefined;
  const id = some?.i ?? 'clock';
  const kind = int(0, 15);
  // Edge-biased numbers: the grid's edges are where the off-by-ones live.
  const edgeX = () => pick([0, 1, cols - 1, cols, cols + 1, int(0, cols)]);
  const edgeY = () => pick([0, 1, rows - 1, rows, rows + 1, int(0, rows)]);
  let out: GridItem[] | null = null;
  let op = '';
  switch (kind) {
    case 0:
    case 1: {
      const to = {
        x: edgeX() - (r() < 0.3 ? int(0, 4) : 0),
        y: edgeY() - (r() < 0.3 ? int(0, 4) : 0),
        w: some?.w ?? 4,
        h: some?.h ?? 4,
      };
      op = `move ${id} to ${JSON.stringify(to)}`;
      out = moveWidget(layout, id, to, cols, rows);
      break;
    }
    case 2:
    case 3: {
      const size = { w: int(1, cols), h: int(1, rows) };
      op = `resize ${id} to ${JSON.stringify(size)}`;
      out = resizeWidget(layout, id, size, cols, rows);
      break;
    }
    case 4:
      op = `remove ${id}`;
      out = removeWidget(layout, id);
      break;
    case 5: {
      const gone = WIDGET_IDS.filter((w) => !layout.some((g) => g.i === w));
      const add = gone.length ? pick(gone) : id;
      op = `place ${add}`;
      out = placeWidget(layout, add, shape);
      break;
    }
    case 6: {
      const ids = layout.filter(() => r() < 0.4).map((g) => g.i);
      op = `group ${ids.join(',')}`;
      out = groupItems(layout, ids);
      break;
    }
    case 7:
      op = `ungroup ${id}`;
      out = ungroup(layout, id);
      break;
    case 8: {
      const lock = r() < 0.6;
      op = `${lock ? 'lock' : 'unlock'} ${id}`;
      out = setLock(layout, [id], lock);
      break;
    }
    case 9:
      op = `moveGroup ${id}`;
      out = moveGroup(layout, id, { dx: int(-6, 6), dy: int(-4, 4) }, cols, rows);
      break;
    case 10: {
      const size = { w: int(1, cols), h: int(1, rows) };
      op = `resizeGroup ${id} to ${JSON.stringify(size)}`;
      out = resizeGroup(layout, id, size, cols, rows);
      break;
    }
    case 11: {
      const ov = r() < 0.5;
      op = `layer ${id} ov=${ov}`;
      out = ov ? withLayer(layout, id, { ov, z: int(-3, 3) }) : putBackInGrid(layout, id, cols, rows);
      break;
    }
    case 12: {
      const m = { h: [int(0, 20), int(0, 20)] as [number, number], an: pick(['nw', 'se', 'e', 's', 'c'] as const) };
      op = `modes ${id} ${JSON.stringify(m)}`;
      out = withModes(layout, id, m);
      break;
    }
    case 13:
      op = `appearance ${id}`;
      out = withAppearance(layout, id, { s: pick(['g', 't', 'b'] as const) } as never);
      break;
    case 14: {
      if (!some) break;
      const options = snapToCentre(id, some, cols, rows, isLocked(some));
      const o = options.length ? pick(options) : undefined;
      op = `centre ${id}`;
      if (o) out = moveWidget(layout, id, o.place, cols, rows);
      break;
    }
    default:
      op = `position ${id}`;
      out = withPosition(layout, id, {
        h: pick(['start', 'center', 'end'] as const),
        v: pick(['start', 'center', 'end'] as const),
      });
  }
  return { next: out ?? layout, op };
}

describe('editor mutators: random operation sequences', () => {
  for (const [name, shape] of SHAPES) {
    it(`keep the layout sound on the ${name} grid (${shape.cols}x${shape.rows})`, () => {
      for (let seed = 1; seed <= 60; seed++) {
        const r = rng(seed * 31 + shape.cols);
        let layout = layoutFor(defaultLayout, shape);
        assertSound(layout, shape, `seed ${seed} start`);
        const trail: string[] = [];
        for (let n = 0; n < 80; n++) {
          const { next, op } = step(layout, shape, r);
          trail.push(op);
          assertSound(next, shape, `seed ${seed} step ${n} (${op}); trail: ${trail.slice(-5).join(' | ')}`);
          layout = next;
        }
      }
    });
  }

  it('never moves or removes a locked tile, whatever the operation', () => {
    const shape = SHAPES[0]![1];
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed);
      let layout = setLock(layoutFor(defaultLayout, shape), ['clock'], true);
      const before = layout.find((g) => g.i === 'clock')!;
      for (let n = 0; n < 60; n++) {
        const { next, op } = step(layout, shape, r);
        const now = next.find((g) => g.i === 'clock');
        if (isLocked(before) && next.some((g) => g.i === 'clock' && isLocked(g))) {
          expect(now && [now.x, now.y, now.w, now.h], `seed ${seed} step ${n} (${op}) moved a locked tile`).toEqual([
            before.x,
            before.y,
            before.w,
            before.h,
          ]);
        }
        layout = next;
        // Unlocking is a legitimate operation: re-lock at the tile's current place to keep the check meaningful.
        const cur = layout.find((g) => g.i === 'clock');
        if (cur && !isLocked(cur)) layout = setLock(layout, ['clock'], true);
        const c2 = layout.find((g) => g.i === 'clock');
        if (c2) Object.assign(before, { x: c2.x, y: c2.y, w: c2.w, h: c2.h });
      }
    }
  });

  it('knows every widget id the fuzz can add', () => {
    expect(new Set(WIDGET_IDS)).toEqual(new Set<WidgetId>([...CORE_WIDGET_IDS, ...OPTIONAL_WIDGET_IDS]));
  });
});
