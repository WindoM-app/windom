import type { ReactNode } from 'react';
import { useSizeMode } from '../../hooks/useSizeMode';
import type { SizeMode } from '../../lib/grid-engine/modes';

/**
 * The box a widget with size modes (#647) draws in. It fills its tile at rest
 * and, on hover and when open, grows over the neighbouring cells by what the
 * tile's `m` says (the tile publishes it as `--grow-*`; see
 * styles/globals/23-size-modes.css). The tile, and so the hit area, never moves.
 * A tile with no `m` gets a box that never grows: its widget still reads
 * `data-mode` to draw its own hover state.
 */
export function SizeModeBox({ children, pin }: { children: ReactNode; pin?: SizeMode }) {
  const { props } = useSizeMode({ pin });
  // aria-expanded is not allowed on a plain group, so it stays in the hook for widgets that name a trigger.
  const rest: Partial<typeof props> = { ...props };
  delete rest['aria-expanded'];
  return (
    <div className="size-box" {...rest}>
      {children}
    </div>
  );
}
