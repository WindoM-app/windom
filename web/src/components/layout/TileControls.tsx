import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Columns2, Lock, Palette, Rows2, Trash2, LayoutGrid } from 'lucide-react';
import { WIDGETS, directionFor, type GridItem } from '../../lib/dashboard-grid';
import { positionOf, type Position } from '../../lib/grid-engine/align';
import { canRemove } from '../../lib/widget-visibility';
import { PositionPicker } from '../ui/PositionPicker';

interface Props {
  item: GridItem;
  onPosition: (p: Position) => void;
  onDirection: (d: 'row' | 'col') => void;
  /** Open the appearance editor from this button. */
  onAppearance: (anchor: HTMLElement) => void;
  onRemove: () => void;
}

/**
 * A tile's pointer controls in edit mode: its label and one pill of icon
 * buttons - content position (a 3 x 3 popover), direction, appearance and
 * remove. The pill shows on hover, selection or focus (always on a touch
 * screen). The buttons are real tab stops; keys typed in them stay in them,
 * because the tile's own keys (arrows move it, C centres, Delete removes) would
 * otherwise fire. Excluded from dragging by the pill's class name.
 */
export function TileControls({ item, onPosition, onDirection, onAppearance, onRemove }: Props) {
  const { label } = WIDGETS[item.i];
  const [placing, setPlacing] = useState(false);
  const pill = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!placing) return;
    pill.current?.querySelector<HTMLElement>('.tile-pop [role="radio"][tabindex="0"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !pill.current?.contains(e.target)) setPlacing(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [placing]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Tab') return;
    if (e.key === 'Escape' && placing) {
      e.preventDefault();
      setPlacing(false);
      opener.current?.focus();
    }
    // Everything else belongs to the control it was typed in, not to the tile.
    if (e.key !== 'Escape') e.stopPropagation();
  };

  const row = directionFor(item) === 'row';
  return (
    <>
      <span className="grid-edit-label" aria-hidden="true">
        {label}
      </span>
      <span
        ref={pill}
        className="tile-toolbar"
        role="group"
        aria-label={`${label} controls`}
        data-open={placing || undefined}
        onKeyDown={onKeyDown}
      >
        <button
          ref={opener}
          type="button"
          className="tile-btn"
          aria-label={`${label} content position`}
          aria-haspopup="true"
          aria-expanded={placing}
          title="Content position"
          onClick={() => setPlacing((p) => !p)}
        >
          <LayoutGrid size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tile-btn"
          aria-label={`${label} content in a row`}
          title={row ? 'Content in a row: switch to a column' : 'Content in a column: switch to a row'}
          aria-pressed={row}
          onClick={() => onDirection(row ? 'col' : 'row')}
        >
          {row ? <Columns2 size={16} aria-hidden="true" /> : <Rows2 size={16} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="tile-btn"
          aria-label={`${label} appearance`}
          aria-haspopup="dialog"
          title="Appearance (A)"
          onClick={(e) => onAppearance(e.currentTarget)}
        >
          <Palette size={16} aria-hidden="true" />
        </button>
        {canRemove(item.i) && !item.lk && (
          <button
            type="button"
            className="tile-btn"
            data-danger
            aria-label={`Remove ${label}`}
            title={`Remove ${label} (Delete)`}
            onClick={onRemove}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
        {placing && (
          <span className="tile-pop">
            <PositionPicker label={`${label} content position`} value={positionOf(item)} onChange={onPosition} />
          </span>
        )}
      </span>
      {item.lk && (
        <span className="grid-edit-badges" aria-hidden="true">
          <Lock size={16} className="grid-edit-lock-badge" />
          Locked
        </span>
      )}
    </>
  );
}
