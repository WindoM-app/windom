import { useRef, type HTMLAttributes } from 'react';
import { useTileGlass } from '../../hooks/useTileGlass';

type TileProps = HTMLAttributes<HTMLDivElement> & { 'data-surface'?: string };

/**
 * A dashboard tile (the props of `tileProps`) that is a pane of Liquid Glass
 * while its surface is Glass or Tint. Used by the page and by the editor, so
 * both draw the same material.
 */
export function GlassTile({ children, ...props }: TileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const style = props.style as Record<string, unknown> | undefined;
  useTileGlass(ref, props['data-surface'], String(style?.['--ap-rr'] ?? ''));
  return (
    <div ref={ref} {...props}>
      {children}
    </div>
  );
}
