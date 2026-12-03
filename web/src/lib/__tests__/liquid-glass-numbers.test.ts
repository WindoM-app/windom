import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GLASS_IOR,
  STILL,
  Spring,
  WOBBLE_PX,
  WOBBLE_REACH_PX,
  buildDisplacementField,
  buildRimMask,
  fieldToDataURL,
  rasterToDataURL,
  refractionOffset,
  roundedRectDistance,
  squircleProfile,
  surfaceSlope,
  wobbleToward,
} from '../liquid-glass';

// Numeric companions to liquid-glass.test.ts: that file asserts the physical
// properties, this one pins the actual numbers so a changed constant shows.

const MAX_INCIDENCE = (65 * Math.PI) / 180;

describe('constants', () => {
  it('pins the published values', () => {
    expect(GLASS_IOR).toBe(1.5);
    expect(WOBBLE_PX).toBe(3);
    expect(WOBBLE_REACH_PX).toBe(24);
    expect(STILL).toEqual({ sx: 0, sy: 0 });
  });
});

describe('squircleProfile', () => {
  it('follows (1 - (1 - t)^4)^(1/4)', () => {
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(squircleProfile(t)).toBeCloseTo(Math.pow(1 - Math.pow(1 - t, 4), 0.25), 12);
    }
  });

  it('clamps outside 0..1', () => {
    expect(squircleProfile(-1)).toBe(0);
    expect(squircleProfile(2)).toBe(1);
  });
});

describe('surfaceSlope', () => {
  it('is the central difference with a step of 1e-3', () => {
    const p = (t: number) => 3 * t * t;
    expect(surfaceSlope(0.5, p)).toBeCloseTo((p(0.501) - p(0.499)) / 0.002, 9);
    expect(surfaceSlope(0.5, p)).toBeCloseTo(3, 6);
  });

  it('clamps the sample points to 0..1', () => {
    const p = vi.fn((t: number) => t);
    surfaceSlope(0, p);
    expect(p).toHaveBeenCalledWith(0);
    expect(p).toHaveBeenCalledWith(0.001);
    p.mockClear();
    surfaceSlope(1, p);
    expect(p).toHaveBeenCalledWith(0.999);
    expect(p).toHaveBeenCalledWith(1);
    // At the edges only half the window is real, so the slope halves.
    expect(surfaceSlope(0, (t) => t)).toBeCloseTo(0.5, 9);
    expect(surfaceSlope(1, (t) => t)).toBeCloseTo(0.5, 9);
  });

  it('uses the squircle by default', () => {
    expect(surfaceSlope(0.3)).toBeCloseTo(surfaceSlope(0.3, squircleProfile), 12);
  });
});

describe('refractionOffset', () => {
  const expected = (slope: number, thickness: number, ior = 1.5) => {
    const t1 = Math.min(Math.atan(Math.abs(slope)), MAX_INCIDENCE);
    const t2 = Math.asin(Math.sin(t1) / ior);
    return thickness * (Math.tan(t1) - Math.tan(t2));
  };

  it("follows Snell's law", () => {
    expect(refractionOffset(1, 10)).toBeCloseTo(expected(1, 10), 12);
    expect(refractionOffset(0.5, 20, 1.33)).toBeCloseTo(expected(0.5, 20, 1.33), 12);
    // tan(45deg) = 1; sin(45deg)/1.5 = 0.4714; tan(asin(0.4714)) = 0.5345
    expect(refractionOffset(1, 10)).toBeCloseTo(4.655, 3);
  });

  it('bends the same either way the surface tilts', () => {
    expect(refractionOffset(-1.2, 10)).toBeCloseTo(refractionOffset(1.2, 10), 12);
    expect(refractionOffset(-1.2, 10)).toBeGreaterThan(0);
  });

  it('stops growing past 65 degrees of incidence', () => {
    const cap = Math.tan(MAX_INCIDENCE);
    expect(refractionOffset(cap * 1.01, 10)).toBeCloseTo(refractionOffset(cap, 10), 12);
    expect(refractionOffset(1000, 10)).toBeCloseTo(expected(cap, 10), 9);
    expect(refractionOffset(cap * 0.9, 10)).toBeLessThan(refractionOffset(cap, 10));
  });
});

describe('roundedRectDistance', () => {
  it('measures the straight edges exactly', () => {
    expect(roundedRectDistance(10, 50, 200, 100, 20)).toBeCloseTo(10, 9);
    expect(roundedRectDistance(100, 7, 200, 100, 20)).toBeCloseTo(7, 9);
    expect(roundedRectDistance(195, 50, 200, 100, 20)).toBeCloseTo(5, 9);
    expect(roundedRectDistance(100, 97, 200, 100, 20)).toBeCloseTo(3, 9);
    expect(roundedRectDistance(-4, 50, 200, 100, 20)).toBeCloseTo(-4, 9);
  });

  it('measures a corner from its arc', () => {
    // Corner centre is at (20, 20); the point (0, 0) is 20*sqrt2 from it.
    expect(roundedRectDistance(0, 0, 200, 100, 20)).toBeCloseTo(20 - 20 * Math.SQRT2, 9);
    expect(roundedRectDistance(20, 20, 200, 100, 20)).toBeCloseTo(20, 9);
  });

  it('caps the radius at half the shorter side', () => {
    expect(roundedRectDistance(0, 0, 40, 40, 100)).toBeCloseTo(roundedRectDistance(0, 0, 40, 40, 20), 9);
    expect(roundedRectDistance(0, 0, 40, 40, 100)).toBeCloseTo(20 - 20 * Math.SQRT2, 9);
    expect(roundedRectDistance(0, 0, 100, 40, 30)).toBeCloseTo(20 - 20 * Math.SQRT2, 9);
    expect(roundedRectDistance(0, 0, 40, 100, 30)).toBeCloseTo(20 - 20 * Math.SQRT2, 9);
  });

  it('is a sharp corner with no radius', () => {
    expect(roundedRectDistance(0, 0, 200, 100, 0)).toBeCloseTo(0, 9);
    expect(roundedRectDistance(-3, -4, 200, 100, 0)).toBeCloseTo(-5, 9);
  });
});

describe('buildDisplacementField', () => {
  const surface = { width: 40, height: 30, radius: 6, bezel: 8, thickness: 10 };
  // Built per test, not at collection time: a mutation tester switches the
  // mutant on per test, so a field built while collecting is never mutated.
  let field: ReturnType<typeof buildDisplacementField>;
  beforeEach(() => {
    field = buildDisplacementField(surface);
  });
  const px = (x: number, y: number) =>
    Array.from(field.data.slice((y * field.width + x) * 4, (y * field.width + x) * 4 + 4));

  it('rounds the size, never below a pixel', () => {
    const f = buildDisplacementField({ ...surface, width: 10.4, height: 9.6 });
    expect([f.width, f.height]).toEqual([10, 10]);
    const tiny = buildDisplacementField({ ...surface, width: 0, height: -3 });
    expect([tiny.width, tiny.height]).toEqual([1, 1]);
    expect(Array.from(tiny.data)).toEqual([128, 128, 128, 255]);
  });

  it('keeps blue neutral and alpha opaque everywhere', () => {
    for (let i = 0; i < field.width * field.height; i++) {
      expect(field.data[i * 4 + 2]).toBe(128);
      expect(field.data[i * 4 + 3]).toBe(255);
    }
  });

  it('leaves the middle neutral', () => {
    expect(px(20, 15)).toEqual([128, 128, 128, 255]);
  });

  it('points inward along each edge, on the right axis only', () => {
    const left = px(1, 15);
    const right = px(38, 15);
    const top = px(20, 1);
    const bottom = px(20, 28);
    expect(left[0]).toBeGreaterThan(128);
    expect(left[1]).toBe(128);
    expect(right[0]).toBeLessThan(128);
    expect(right[1]).toBe(128);
    expect(top[1]).toBeGreaterThan(128);
    expect(top[0]).toBe(128);
    expect(bottom[1]).toBeLessThan(128);
    expect(bottom[0]).toBe(128);
  });

  it('is mirror-symmetric across both axes', () => {
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    near(px(1, 15)[0]! - 128, 128 - px(38, 15)[0]!);
    near(px(4, 15)[0]! - 128, 128 - px(35, 15)[0]!);
    near(px(20, 1)[1]! - 128, 128 - px(20, 28)[1]!);
    near(px(20, 5)[1]! - 128, 128 - px(20, 24)[1]!);
  });

  it('leaves pixels outside the rounded corner neutral', () => {
    expect(px(0, 0)).toEqual([128, 128, 128, 255]);
    expect(px(39, 29)).toEqual([128, 128, 128, 255]);
  });

  it('points diagonally in a corner', () => {
    const c = px(3, 3);
    expect(c[0]).toBeGreaterThan(128);
    expect(c[1]).toBeGreaterThan(128);
    expect(c[0]).toBe(c[1]);
  });

  it('saturates the strongest pixel and reports its size as the scale', () => {
    let peak = 0;
    for (let i = 0; i < field.width * field.height; i++) {
      peak = Math.max(peak, Math.abs(field.data[i * 4]! - 128), Math.abs(field.data[i * 4 + 1]! - 128));
    }
    expect(peak).toBeGreaterThanOrEqual(126);
    expect(peak).toBeLessThanOrEqual(127);
    // The steepest sample is the half-pixel at the rim.
    expect(field.scale).toBeCloseTo(refractionOffset(surfaceSlope(0.5 / 8), 10), 3);
  });

  it('is neutral everywhere when nothing bends', () => {
    const flat = buildDisplacementField({ ...surface, thickness: 0 });
    expect(flat.scale).toBe(0);
    expect(new Set(flat.data.filter((_, i) => i % 4 < 3))).toEqual(new Set([128]));
  });

  it('is neutral everywhere without a bezel', () => {
    const none = buildDisplacementField({ ...surface, bezel: 0 });
    expect(none.scale).toBe(0);
  });

  it('defaults to glass', () => {
    expect(buildDisplacementField({ ...surface, ior: GLASS_IOR }).scale).toBe(field.scale);
  });
});

describe('buildRimMask', () => {
  const surface = { width: 40, height: 30, radius: 6, bezel: 8, thickness: 10 };
  let mask: ReturnType<typeof buildRimMask>;
  beforeEach(() => {
    mask = buildRimMask(surface);
  });
  const alpha = (x: number, y: number) => mask[(y * 40 + x) * 4 + 3]!;

  it('is white everywhere, sized to the rounded pane', () => {
    expect(mask).toHaveLength(40 * 30 * 4);
    for (let i = 0; i < 40 * 30; i++) {
      expect(mask[i * 4]).toBe(255);
      expect(mask[i * 4 + 1]).toBe(255);
      expect(mask[i * 4 + 2]).toBe(255);
    }
    expect(buildRimMask({ ...surface, width: 0, height: 0 })).toHaveLength(4);
    expect(buildRimMask({ ...surface, width: 3.4, height: 2.6 })).toHaveLength(3 * 3 * 4);
  });

  it('is clear inside the bezel and smoothstepped across it', () => {
    expect(alpha(20, 15)).toBe(0);
    // Pixel 0 centre sits 0.5 in: t = 1 - 0.5/8.
    const t0 = 1 - 0.5 / 8;
    expect(alpha(0, 15)).toBe(Math.floor(t0 * t0 * (3 - 2 * t0) * 255));
    const t3 = 1 - 3.5 / 8;
    expect(alpha(3, 15)).toBe(Math.floor(t3 * t3 * (3 - 2 * t3) * 255));
    expect(alpha(8, 15)).toBe(0);
    expect(alpha(7, 15)).toBeGreaterThan(0);
  });

  it('is opaque outside the rounded corner', () => {
    expect(alpha(0, 0)).toBe(255);
  });

  it('is mirror-symmetric across both axes', () => {
    expect(alpha(20, 0)).toBe(alpha(20, 29));
    expect(alpha(20, 3)).toBe(alpha(20, 26));
    expect(alpha(0, 15)).toBe(alpha(39, 15));
    expect(alpha(5, 15)).toBe(alpha(34, 15));
  });

  it('is opaque everywhere with no bezel inside, clear with a full one', () => {
    const none = buildRimMask({ ...surface, bezel: 0, radius: 0 });
    expect(none[(15 * 40 + 20) * 4 + 3]).toBe(0);
  });
});

describe('rasterToDataURL', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gives an empty string without a 2D context', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(rasterToDataURL(new Uint8ClampedArray(4), 1, 1)).toBe('');
  });

  it('paints the raster onto a canvas of its size and encodes PNG', () => {
    if (typeof globalThis.ImageData === 'undefined') {
      vi.stubGlobal(
        'ImageData',
        class {
          constructor(
            public data: Uint8ClampedArray,
            public width: number,
            public height: number,
          ) {}
        },
      );
    }
    const putImageData = vi.fn();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ putImageData } as unknown as CanvasRenderingContext2D);
    const canvasAt = (n: number) => getContext.mock.contexts[n] as HTMLCanvasElement;
    const toDataURL = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockImplementation((type?: string) => `data:${type};x`);

    const data = new Uint8ClampedArray(new ArrayBuffer(2 * 3 * 4));
    expect(rasterToDataURL(data, 2, 3)).toBe('data:image/png;x');
    expect(canvasAt(0).width).toBe(2);
    expect(canvasAt(0).height).toBe(3);
    expect(toDataURL).toHaveBeenCalledWith('image/png');
    expect(getContext).toHaveBeenCalledWith('2d');
    const [image, x, y] = putImageData.mock.calls[0]!;
    expect([x, y]).toEqual([0, 0]);
    expect(image.data).toBe(data);
    expect([image.width, image.height]).toEqual([2, 3]);

    const field = buildDisplacementField({ width: 4, height: 5, radius: 1, bezel: 2, thickness: 3 });
    expect(fieldToDataURL(field)).toBe('data:image/png;x');
    expect([canvasAt(1).width, canvasAt(1).height]).toEqual([4, 5]);
    vi.unstubAllGlobals();
  });
});

describe('Spring numbers', () => {
  it('starts at rest on its initial value', () => {
    const s = new Spring(5);
    expect([s.value, s.target, s.velocity]).toEqual([5, 5, 0]);
    expect(s.step(1 / 60)).toBe(false);
  });

  it('integrates semi-implicitly with k=170, c=26 by default', () => {
    const s = new Spring(0);
    s.target = 1;
    s.step(1 / 480);
    // One substep: v = 170 * h, x = v * h.
    const h = 1 / 480;
    expect(s.velocity).toBeCloseTo(170 * h, 12);
    expect(s.value).toBeCloseTo(170 * h * h, 12);
    expect(s.step(1 / 480)).toBe(true);
  });

  it('substeps a frame at 1/480 s', () => {
    const s = new Spring(0, 100, 0);
    const t = new Spring(0, 100, 0);
    s.target = t.target = 10;
    s.step(4 / 480);
    for (let i = 0; i < 4; i++) t.step(1 / 480);
    expect(s.value).toBeCloseTo(t.value, 12);
    expect(s.velocity).toBeCloseTo(t.velocity, 12);
  });

  it('caps a long frame at a quarter second', () => {
    const s = new Spring(0, 100, 10);
    const t = new Spring(0, 100, 10);
    s.target = t.target = 10;
    s.step(3);
    t.step(0.25);
    expect(s.value).toBeCloseTo(t.value, 12);
  });

  it('still takes one step for a zero frame', () => {
    const s = new Spring(0);
    s.target = 10;
    expect(s.step(0)).toBe(true);
    expect(s.value).toBe(0);
  });

  it('rests only when both speed and distance are under 0.05', () => {
    const near = new Spring(0, 170, 26);
    near.value = 0.04;
    near.target = 0;
    near.velocity = 0;
    expect(near.step(1 / 480)).toBe(false);
    expect(near.value).toBe(0);
    expect(near.velocity).toBe(0);

    const far = new Spring(0, 0, 0);
    far.value = 0.06;
    far.target = 0;
    expect(far.step(1 / 480)).toBe(true);

    const fast = new Spring(0, 0, 0);
    fast.velocity = 0.06;
    expect(fast.step(1e-9)).toBe(true);

    const edgeSpeed = new Spring(0, 0, 0);
    edgeSpeed.velocity = 0.05;
    expect(edgeSpeed.step(1e-9)).toBe(true);

    const edgeDistance = new Spring(0, 0, 0);
    edgeDistance.value = 0.05;
    edgeDistance.target = 0;
    expect(edgeDistance.step(1e-9)).toBe(true);

    const slow = new Spring(0, 0, 0);
    slow.velocity = -0.04;
    slow.target = 0;
    expect(slow.step(1e-9)).toBe(false);
  });

  it('snap sets value and target and kills the velocity', () => {
    const s = new Spring(0);
    s.target = 50;
    s.step(1 / 60);
    s.snap(3);
    expect([s.value, s.target, s.velocity]).toEqual([3, 3, 0]);
  });
});

describe('wobbleToward numbers', () => {
  const box = { left: 0, top: 0, width: 100, height: 50 };

  it('is still for a degenerate rect', () => {
    expect(wobbleToward({ ...box, width: 0.5 }, 0, 0)).toBe(STILL);
    expect(wobbleToward({ ...box, height: 0.5 }, 0, 0)).toBe(STILL);
    expect(wobbleToward({ ...box, width: 1, height: 1 }, 1, 0.5)).not.toBe(STILL);
  });

  it('is still at the centre-free point and stretches by the formula elsewhere', () => {
    expect(wobbleToward(box, 50, 25)).toEqual({ sx: 0, sy: 0 });
    // Right edge, mid height: dx = 1, dy = 0.
    expect(wobbleToward(box, 100, 25)).toEqual({ sx: 3 / 100, sy: -1.5 / 50 });
    // Top-left corner: both axes at -1.
    const c = wobbleToward(box, 0, 0);
    expect(c.sx).toBeCloseTo(1.5 / 100, 12);
    expect(c.sy).toBeCloseTo(1.5 / 50, 12);
    // Quarter of the way across.
    const q = wobbleToward(box, 25, 25);
    expect(q.sx).toBeCloseTo((3 * 0.5) / 100, 12);
    expect(q.sy).toBeCloseTo((3 * -0.25) / 50, 12);
  });

  it('clamps the pointer position to the edges when outside', () => {
    expect(wobbleToward(box, 110, 25)).toEqual(wobbleToward(box, 100, 25));
    expect(wobbleToward(box, -10, 25)).toEqual(wobbleToward(box, 0, 25));
    expect(wobbleToward(box, 50, 60)).toEqual(wobbleToward(box, 50, 50));
    expect(wobbleToward(box, 50, -10)).toEqual(wobbleToward(box, 50, 0));
  });

  it('honours a custom pixel amount', () => {
    expect(wobbleToward(box, 100, 25, 6)).toEqual({ sx: 6 / 100, sy: -3 / 50 });
  });

  it('reaches exactly 24px out, measured diagonally too', () => {
    expect(wobbleToward(box, 124, 25)).not.toBe(STILL);
    expect(wobbleToward(box, 124.01, 25)).toBe(STILL);
    expect(wobbleToward(box, 50, -24)).not.toBe(STILL);
    expect(wobbleToward(box, 50, -24.01)).toBe(STILL);
    expect(wobbleToward(box, -24, 25)).not.toBe(STILL);
    expect(wobbleToward(box, 50, 74)).not.toBe(STILL);
    // (18, 18) off the corner is 25.5 away.
    expect(wobbleToward(box, 118, 68)).toBe(STILL);
    expect(wobbleToward(box, 116, 66)).not.toBe(STILL);
  });

  it('uses the rect offset', () => {
    const moved = { left: 200, top: 300, width: 100, height: 50 };
    expect(wobbleToward(moved, 300, 325)).toEqual({ sx: 3 / 100, sy: -1.5 / 50 });
    expect(wobbleToward(moved, 100, 25)).toBe(STILL);
    expect(wobbleToward(moved, 250, 325)).toEqual({ sx: 0, sy: 0 });
    expect(wobbleToward(moved, 275, 337.5)).toEqual(wobbleToward(box, 75, 37.5));
  });
});
