import { useEffect, useRef } from 'react';
import { STILL, Spring, wobbleToward } from '../lib/liquid-glass';
import { registerGlassSurface, type GlassKey } from '../lib/glass-registry';
import { fieldFor } from '../components/GlassFilters';
import { rimMaskFor } from '../lib/glass-registry';

/**
 * Makes an element a pane of liquid glass.
 *
 * Two jobs. It measures the element so a displacement field can be generated
 * for that exact geometry, and it lets the pane give a little under the
 * pointer, like liquid.
 *
 * The light is fixed, from the upper left. It used to follow the pointer; the
 * moving highlight read as a torch more than as glass, so it went (2026-12).
 * What answers the pointer now is the shape: a pane leans toward a pointer
 * that comes near (wobbleToward, a few pixels at most) through underdamped
 * springs, so it gathers, overshoots once and settles - liquid, not rubber.
 */

type Pane = {
  el: HTMLElement;
  key: GlassKey;
  /** The pane's give, sprung: scale offsets on each axis. */
  sx: Spring;
  sy: Spring;
  /** True while the pane changes size (opening, closing): it does not wobble then. */
  resizing: boolean;
  /**
   * Last known box, cached.
   *
   * Reading `getBoundingClientRect` inside the frame loop forces a synchronous
   * layout, and because the loop also writes custom properties, the sequence
   * became write-read-write-read across every pane on every frame - the
   * browser re-laying-out six times a frame to answer questions whose answers
   * had not changed. Geometry only moves on resize or scroll, so it is read
   * there and only there.
   */
  rect: DOMRect | null;
};

const panes = new Set<Pane>();

// Soft and underdamped: critical damping for k=260 is 2*sqrt(260) = 32, so 14
// overshoots once, visibly, and settles in about half a second.
const WOBBLE_STIFFNESS = 260;
const WOBBLE_DAMPING = 14;

let frame = 0;
let lastTime = 0;
let pointerBound = false;
let reduced = false;
let pointerX = -1e4;
let pointerY = -1e4;

/** The fixed light, upper left of the window. */
function light(): { x: number; y: number } {
  return { x: window.innerWidth * 0.3, y: -window.innerHeight * 0.2 };
}

function aim(): void {
  const still = reduced || document.body.classList.contains('focus-active');
  for (const pane of panes) {
    const w = still || pane.resizing || !pane.rect ? STILL : wobbleToward(pane.rect, pointerX, pointerY);
    pane.sx.target = w.sx;
    pane.sy.target = w.sy;
  }
}

function onPointerMove(event: PointerEvent): void {
  pointerX = event.clientX;
  pointerY = event.clientY;
  aim();
  start();
}

function onPointerLeave(): void {
  pointerX = -1e4;
  pointerY = -1e4;
  aim();
  start();
}

/** Where the light falls on each pane, and where its wallpaper copy sits: only changes with geometry. */
function place(): void {
  const { x: lx, y: ly } = light();
  for (const pane of panes) {
    const { el, rect } = pane;
    if (!rect || rect.width === 0 || rect.height === 0) continue;

    // Where the light sits over this pane, as a percentage of its own box.
    el.style.setProperty('--glass-lx', `${(((lx - rect.left) / rect.width) * 100).toFixed(1)}%`);
    el.style.setProperty('--glass-ly', `${(((ly - rect.top) / rect.height) * 100).toFixed(1)}%`);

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
 * The wobble, written every frame while it moves, about the pane's centre.
 *
 * Set inline and only while the pane is off rest: any `scale` value makes the
 * pane the containing block of its `position: fixed` children, so a pane at
 * rest carries none.
 */
function paint(): void {
  for (const { el, sx, sy } of panes) {
    const still = Math.abs(sx.value) < 1e-4 && Math.abs(sy.value) < 1e-4 && sx.target === 0 && sy.target === 0;
    if (still) el.style.removeProperty('scale');
    else el.style.scale = `${(1 + sx.value).toFixed(5)} ${(1 + sy.value).toFixed(5)}`;
  }
}

/**
 * Re-read every pane's position and re-align its wallpaper copy. Panes are
 * re-measured on resize and scroll; this is for the one other way they move,
 * a widget dragged to new cells of the dashboard grid.
 */
export function remeasureGlass(): void {
  for (const pane of panes) pane.rect = pane.el.getBoundingClientRect();
  place();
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

function tick(now: number): void {
  const dt = lastTime ? (now - lastTime) / 1000 : 1 / 60;
  lastTime = now;

  let moving = false;
  for (const pane of panes) {
    if (pane.sx.step(dt)) moving = true;
    if (pane.sy.step(dt)) moving = true;
  }
  paint();

  // Stop once every pane is still. An idle new tab holds no frame loop open.
  if (moving) frame = requestAnimationFrame(tick);
  else frame = 0;
}

function start(): void {
  if (frame || reduced) return;
  lastTime = 0;
  frame = requestAnimationFrame(tick);
}

function bindPointer(): void {
  if (pointerBound) return;
  pointerBound = true;

  // Not every environment that renders these components has the full window
  // API - jsdom under test has neither matchMedia nor ResizeObserver. The
  // material is decoration, so it degrades to a still pane rather than
  // taking the component down with it.
  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  const apply = (): void => {
    reduced = query?.matches ?? true;
    if (reduced) {
      // Still panes: same material, no movement.
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      for (const pane of panes) {
        pane.sx.snap(0);
        pane.sy.snap(0);
      }
      paint();
    }
  };
  apply();
  query?.addEventListener('change', apply);

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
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

    bindPointer();
    const pane: Pane = {
      el,
      key,
      sx: new Spring(0, WOBBLE_STIFFNESS, WOBBLE_DAMPING),
      sy: new Spring(0, WOBBLE_STIFFNESS, WOBBLE_DAMPING),
      resizing: false,
      rect: null,
    };
    panes.add(pane);

    // Geometry is cheap and must stay current; the field is expensive and can
    // afford to wait. Splitting them is the whole fix for the half-second of
    // script that opening a panel used to cost.
    const measure = (): void => {
      pane.rect = el.getBoundingClientRect();
      place();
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
      pane.resizing = false;
      place();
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
      // A pane changing size does not also wobble: settle it until the new size holds.
      pane.resizing = true;
      pane.sx.snap(0);
      pane.sy.snap(0);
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
      el.style.removeProperty('scale');
    };
  }, [key]);

  return ref;
}
