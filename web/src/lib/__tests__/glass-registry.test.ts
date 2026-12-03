import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as GlassRegistry from '../glass-registry';
import type * as LiquidGlass from '../liquid-glass';

const raster = vi.hoisted(() => vi.fn((_data: Uint8ClampedArray, w: number, h: number) => `data:${w}x${h}`));
vi.mock('../liquid-glass', async (importOriginal) => ({
  ...(await importOriginal<typeof LiquidGlass>()),
  rasterToDataURL: raster,
}));

type Registry = typeof GlassRegistry;
let reg: Registry;

beforeEach(async () => {
  // The registry is a module-level store; a fresh copy per test keeps them independent.
  vi.resetModules();
  raster.mockClear();
  reg = await import('../glass-registry');
});

describe('registerGlassSurface', () => {
  it('buckets the size to 8px and names the filter after key, size and radius', () => {
    const s = reg.registerGlassSurface('panel', 517, 403, 23.6);
    expect(s.id).toBe('glass-panel-520x400r24');
    expect(s).toMatchObject({ key: 'panel', width: 520, height: 400, radius: 24, thickness: 34, bezel: 56 });
  });

  it('never buckets below 8px', () => {
    const s = reg.registerGlassSurface('dock', 2, 0, 0);
    expect(s.id).toBe('glass-dock-8x8r0');
    expect(s.width).toBe(8);
    expect(s.height).toBe(8);
  });

  it('rounds half a bucket up', () => {
    expect(reg.registerGlassSurface('dock', 100, 44, 0).id).toBe('glass-dock-104x48r0');
    expect(reg.registerGlassSurface('dock', 99, 43, 0).id).toBe('glass-dock-96x40r0');
  });

  it('caps the bezel at a sixth of the shorter side', () => {
    expect(reg.registerGlassSurface('sidebar', 216, 800, 0).bezel).toBe(36);
    expect(reg.registerGlassSurface('sidebar', 800, 216, 0).bezel).toBe(36);
    // Large enough that the preset wins.
    expect(reg.registerGlassSurface('sidebar', 600, 600, 0).bezel).toBe(48);
  });

  it('uses each preset', () => {
    expect(reg.GLASS_PRESETS).toEqual({
      panel: { bezel: 56, thickness: 34 },
      sidebar: { bezel: 48, thickness: 30 },
      dock: { bezel: 22, thickness: 20 },
      quote: { bezel: 20, thickness: 14 },
    });
    expect(reg.registerGlassSurface('quote', 400, 400, 8)).toMatchObject({ bezel: 20, thickness: 14 });
  });

  it('reuses a registered geometry without notifying again', () => {
    const listener = vi.fn();
    reg.subscribeGlassSurfaces(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0].size).toBe(0);

    const a = reg.registerGlassSurface('panel', 520, 400, 24);
    expect(listener).toHaveBeenCalledTimes(2);
    const b = reg.registerGlassSurface('panel', 521, 399, 24.2);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(b).toEqual(a);
  });
});

describe('subscribeGlassSurfaces', () => {
  it('hands each listener a snapshot, and stops after unsubscribe', () => {
    reg.registerGlassSurface('dock', 64, 64, 16);
    const listener = vi.fn();
    const unsubscribe = reg.subscribeGlassSurfaces(listener);
    const first = listener.mock.calls[0]![0] as Map<string, unknown>;
    expect([...first.keys()]).toEqual(['glass-dock-64x64r16']);

    reg.registerGlassSurface('panel', 200, 200, 0);
    const second = listener.mock.calls[1]![0] as Map<string, unknown>;
    expect([...second.keys()]).toEqual(['glass-dock-64x64r16', 'glass-panel-200x200r0']);
    // A snapshot, not the live store.
    expect(first.size).toBe(1);

    unsubscribe();
    reg.registerGlassSurface('quote', 300, 300, 0);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('rimMaskFor', () => {
  it('rasterises once per id at the rounded size', () => {
    const surface = { width: 40.4, height: 23.6, radius: 4, bezel: 6, thickness: 10 };
    expect(reg.rimMaskFor(surface, 'm1')).toBe('data:40x24');
    expect(reg.rimMaskFor(surface, 'm1')).toBe('data:40x24');
    expect(raster).toHaveBeenCalledTimes(1);
    const mask = raster.mock.calls[0]![0];
    expect(mask).toHaveLength(40 * 24 * 4);

    expect(reg.rimMaskFor(surface, 'm2')).toBe('data:40x24');
    expect(raster).toHaveBeenCalledTimes(2);
  });

  it('caches an empty url too', () => {
    raster.mockReturnValueOnce('');
    const surface = { width: 8, height: 8, radius: 0, bezel: 2, thickness: 2 };
    expect(reg.rimMaskFor(surface, 'empty')).toBe('');
    expect(reg.rimMaskFor(surface, 'empty')).toBe('');
    expect(raster).toHaveBeenCalledTimes(1);
  });
});
