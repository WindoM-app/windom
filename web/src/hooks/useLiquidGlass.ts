import { useEffect, useRef } from 'react';
import { registerGlassSurface, type GlassKey } from '../lib/glass-registry';
import { fieldFor } from '../components/GlassFilters';
import { rimMaskFor } from '../lib/glass-registry';

/**
 * Makes an element a pane of liquid glass.
 *
 * It measures the element so a displacement field can be generated for that
 * exact geometry, and keeps a copy of the wallpaper aligned behind its rim.
 * The specular light is static (glass.css): there is no pointer-driven light.
 */

type Pane = {
  el: HTMLElement;
  key: GlassKey;
  /**
   * Last known box, cached.
   *
   * Geometry only moves on resize, scroll or a grid move, so it is read there
   * and not on every paint.
   */
  rect: DOMRect | null;
};

const panes = new Set<Pane>();

function paint(): void {
  for (const pane of panes) {
    const { el, rect } = pane;
    if (!rect || rect.width === 0 || rect.height === 0) continue;

    // Align this pane's copy of the wallpaper with the real one.
    //
    // `backdrop-filter` will not refract - a displacement map fed by feImage
    // returns nothing there and the backdrop is erased rather than bent. So the
    // rim displaces its own copy of the wallpaper with `filter:`, which does
    // work, and the copy has to be positioned so it lines up with the original
    // behind the pane. #bg-zoom-layer is fixed and covers the viewport, so
    // offsetting the background by the pane's own origin is the whole alignment.
    el.style.setProperty('--glass-wall-x', `${(-rect.left).toFixed(0)}px`);
    el.style.setProperty('--glass-wall-y', `${(-rect.top).toFixed(0)}px`);
  }
}

/**
 * Re-read every pane's position and re-align its wallpaper copy. Panes are
 * re-measured on resize and scroll; this is for the one other way they move,
 * a widget dragged to new cells of the dashboard grid.
 */
export function remeasureGlass(): void {
  for (const pane of panes) pane.rect = pane.el.getBoundingClientRect();
  paint();
}

/**
 * The wallpaper currently behind everything, as a CSS `url(...)`.
 *
 * Read from the live layer rather than from settings: it is the element that
 * actually decides what is on screen, it already handles the default gradient
 * and the local-upload case, and reading it cannot drift out of sync with what
 * the viewer sees.
 */
function wallpaperImage(): string {
  const layer = document.getElementById('bg-zoom-layer');
  if (!layer) return 'none';
  return getComputedStyle(layer).backgroundImage || 'none';
}

function publishWallpaper(): void {
  const image = wallpaperImage();
  const size = `${window.innerWidth}px ${window.innerHeight}px`;
  for (const { el } of panes) {
    el.style.setProperty('--glass-wall', image);
    el.style.setProperty('--glass-wall-size', size);
  }
}

/**
 * Make `el` a pane of liquid glass until the returned function is called.
 * The hook below is this for a ref; tiles (`useTileGlass`) call it for an
 * element that is only a pane while its surface is glass.
 */
export function attachGlass(el: HTMLElement, key: GlassKey): () => void {
  const pane: Pane = { el, key, rect: null };
  panes.add(pane);

  // Geometry is cheap and must stay current; the field is expensive and can
  // afford to wait. Splitting them is the whole fix for the half-second of
  // script that opening a panel used to cost.
  const measure = (): void => {
    pane.rect = el.getBoundingClientRect();
  };

  /**
   * Build the pane's displacement field and apply it, once it can be used.
   *
   * The decode is the whole point. `feImage` takes a data URL and decodes it
   * asynchronously; a filter evaluated before that resolves produces nothing,
   * and the pane does not refract its backdrop but erases it. Applying the
   * filter only after `decode()` settles is what makes the difference between
   * a lens and a flat grey rectangle.
   */
  let cancelled = false;
  let settle = 0;

  const regenerate = (): void => {
    const rect = el.getBoundingClientRect();
    pane.rect = rect;
    if (rect.width < 2 || rect.height < 2) return;

    const radius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const surface = registerGlassSurface(key, rect.width, rect.height, radius);
    const field = fieldFor(surface, surface.id);
    if (!field.href) return;

    el.style.setProperty('--glass-rim', `url("${rimMaskFor(surface, surface.id)}")`);
    publishWallpaper();

    const img = new Image();
    img.src = field.href;
    void (async () => {
      try {
        await img.decode();
        if (cancelled) return;
        el.style.setProperty('--glass-refract', `url(#${surface.id})`);
        el.style.setProperty('--glass-lens', '1');
        paint();
      } catch {
        // A field that will not decode is not worth retrying; the pane keeps
        // its drawn edge and loses only the lensing.
      }
    })();
  };

  /**
   * Rasterise only once the element has stopped moving.
   *
   * A field is a pass over every pixel of the pane plus a PNG encode - about
   * two million operations for a 520x680 panel. The settings panel opens by
   * animating from a 42px button to a full sheet and a ResizeObserver fires
   * on every frame of that, so generating per frame cost 519ms of script for
   * a single open. Nothing needs a field mid-transition.
   */
  const scheduleRegenerate = (): void => {
    // The lens goes away the moment the pane starts moving, and does not come
    // back until a field has been built for the size it ended up.
    //
    // It carries a full copy of the wallpaper masked to the bezel, and both
    // the mask and the alignment are built for one exact geometry. Leave it
    // visible through a resize and it paints that wallpaper unmasked at the
    // wrong size - which is what was tearing across the screen for the length
    // of every panel transition.
    el.style.setProperty('--glass-lens', '0');
    measure();
    paint();
    window.clearTimeout(settle);
    settle = window.setTimeout(regenerate, 140);
  };

  measure();
  paint();

  scheduleRegenerate();

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleRegenerate) : null;
  observer?.observe(el);

  // Scrolling moves a pane under a light that has not moved, so the cache
  // has to be refreshed - but passively and coalesced, never from the frame
  // loop.
  window.addEventListener('scroll', measure, { passive: true, capture: true });
  window.addEventListener('resize', measure, { passive: true });

  return () => {
    cancelled = true;
    window.clearTimeout(settle);
    observer?.disconnect();
    window.removeEventListener('scroll', measure, { capture: true });
    window.removeEventListener('resize', measure);
    panes.delete(pane);
    // The field belongs to this registration: a pane that stops being glass must not keep a rim.
    for (const name of ['--glass-refract', '--glass-rim', '--glass-lens', '--glass-wall', '--glass-wall-size'])
      el.style.removeProperty(name);
  };
}

/**
 * @param existing a ref the component already holds, when it needs the element
 *   for something of its own. Passing it keeps one ref on the node rather than
 *   two, which JSX will not accept anyway.
 */
export function useLiquidGlass<T extends HTMLElement>(
  key: GlassKey,
  existing?: React.RefObject<T | null>,
): React.RefObject<T | null> {
  const own = useRef<T>(null);
  const ref = existing ?? own;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return attachGlass(el, key);
  }, [key]);

  return ref;
}
