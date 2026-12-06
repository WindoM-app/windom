import { useLayoutEffect, type RefObject } from 'react';
import { attachGlass } from './useLiquidGlass';

/** The surfaces that are Liquid Glass: Glass, and Tint (glass with a colour in its body). */
const isGlassSurface = (surface: string | undefined): boolean => surface === 'g' || surface === 't';

/** The element the pane goes in: the box a tile with size modes grows, else the tile itself. */
function paneHostOf(tile: HTMLElement): HTMLElement {
  return tile.querySelector<HTMLElement>(':scope > .size-box') ?? tile;
}

/**
 * Lays a pane of Liquid Glass behind a host's content and registers it.
 * The pane is an element of its own (a child of the tile, or of the box a tile
 * with size modes grows) rather than the tile: the tile's corner is in
 * container units of the tile, which only resolve for a child of it, and a
 * pane that is nothing but glass cannot disturb the widget's own stacking.
 */
function mountPane(host: HTMLElement): () => void {
  const pane = document.createElement('span');
  pane.className = 'tile-glass';
  pane.setAttribute('aria-hidden', 'true');
  host.prepend(pane);
  const detach = attachGlass(pane, 'panel');
  return () => {
    detach();
    pane.remove();
  };
}

/**
 * Makes a dashboard tile a pane of real Liquid Glass (lib/liquid-glass.ts), for
 * every widget, while its effective surface is Glass or Tint - and only then:
 * on any other surface no pane exists, so a tile that is not glass pays for no
 * field, no wallpaper copy and no light.
 *
 * The pane lives in the `.size-box` of a tile with size modes, so the glass
 * grows with the box. `radiusKey` (the tile's corner) re-registers it when the
 * corner changes without the size changing, because a field is cut for one
 * exact radius.
 */
export function useTileGlass(tile: RefObject<HTMLElement | null>, surface: string | undefined, radiusKey?: string) {
  const active = isGlassSurface(surface);
  useLayoutEffect(() => {
    const host = tile.current;
    if (!host || !active) return;
    return mountPane(paneHostOf(host));
  }, [tile, active, radiusKey]);
}

/** One editor tile that may be glass: its widget id, effective surface and corner. */
export type EditTileGlass = { id: string; surface?: string; rr?: string };

/**
 * The editor's tiles are drawn by react-grid-layout, which owns their elements,
 * so they are found by class rather than by ref. Same rule as `useTileGlass`:
 * a pane only while Glass or Tint.
 */
export function useEditTileGlass(tiles: readonly EditTileGlass[]) {
  const signature = tiles
    .filter((t) => isGlassSurface(t.surface))
    .map((t) => `${t.id}:${t.rr ?? ''}`)
    .join('|');
  useLayoutEffect(() => {
    if (!signature) return;
    const undo: Array<() => void> = [];
    for (const entry of signature.split('|')) {
      const host = document.querySelector<HTMLElement>(`.grid-edit-tile.grid-tile-${entry.split(':')[0]}`);
      if (host) undo.push(mountPane(host));
    }
    return () => undo.forEach((fn) => fn());
  }, [signature]);
}
