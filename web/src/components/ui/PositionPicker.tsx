import { useRef, type KeyboardEvent } from 'react';
import type { Align } from '../../lib/dashboard-grid';
import { ALIGN_ORDER, stepPosition, type Position } from '../../lib/grid-engine/align';

interface Props {
  label: string;
  value: Position;
  onChange: (next: Position) => void;
}

const V_NAMES: Record<Align, string> = { start: 'top', center: 'middle', end: 'bottom' };
const H_NAMES: Record<Align, string> = { start: 'start', center: 'centre', end: 'end' };
const SWAPPED: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' };

/** "Content centred", or "Content top, start": the name of one of the nine spots. */
export const positionName = ({ h, v }: Position) =>
  h === 'center' && v === 'center' ? 'Content centred' : `Content ${V_NAMES[v]}, ${H_NAMES[h]}`;

/**
 * Nine spots in a 3 x 3, one chosen: where a block of content sits in its box.
 * Horizontal is start/end (so the grid mirrors itself in a right-to-left page);
 * the arrow keys move the choice, and the left and right arrows swap there.
 */
export function PositionPicker({ label, value, onChange }: Props) {
  const root = useRef<HTMLSpanElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const rtl = root.current !== null && getComputedStyle(root.current).direction === 'rtl';
    const key = rtl ? (SWAPPED[event.key] ?? event.key) : event.key;
    const next = stepPosition(value, key);
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(next);
    root.current?.querySelector<HTMLElement>(`[data-h='${next.h}'][data-v='${next.v}']`)?.focus();
  };

  return (
    <span ref={root} className="position-picker" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {ALIGN_ORDER.flatMap((v) =>
        ALIGN_ORDER.map((h) => {
          const here = { h, v };
          return (
            <button
              key={`${v}-${h}`}
              type="button"
              role="radio"
              aria-checked={value.h === h && value.v === v}
              tabIndex={value.h === h && value.v === v ? 0 : -1}
              data-h={h}
              data-v={v}
              aria-label={positionName(here)}
              title={positionName(here)}
              onClick={() => onChange(here)}
            />
          );
        }),
      )}
    </span>
  );
}
