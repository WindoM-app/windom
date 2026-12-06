import { Columns2, Lock, Palette, Rows2 } from 'lucide-react';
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
 * A tile's pointer controls in edit mode: the label, content position and direction, appearance
 * and remove. Out of the tab order - the tile itself takes the keys (C centres,
 * A opens appearance, Delete removes) - and excluded from dragging by their class names.
 */
export function TileControls({ item, onPosition, onDirection, onAppearance, onRemove }: Props) {
  const { label } = WIDGETS[item.i];
  return (
    <>
      <span className="grid-edit-label" aria-hidden="true">
        {label}
      </span>
      <span className="grid-edit-align">
        <PositionPicker label={`${label} content position`} value={positionOf(item)} onChange={onPosition} />
        <button
          type="button"
          className="grid-edit-direction"
          tabIndex={-1}
          aria-label={`${label} content in a row`}
          title={
            directionFor(item) === 'row'
              ? 'Content in a row: switch to a column'
              : 'Content in a column: switch to a row'
          }
          aria-pressed={directionFor(item) === 'row'}
          onClick={() => onDirection(directionFor(item) === 'row' ? 'col' : 'row')}
        >
          {directionFor(item) === 'row' ? (
            <Columns2 size={12} aria-hidden="true" />
          ) : (
            <Rows2 size={12} aria-hidden="true" />
          )}
        </button>
      </span>
      <button
        type="button"
        className="grid-edit-appearance"
        tabIndex={-1}
        aria-label={`${label} appearance`}
        aria-haspopup="dialog"
        title="Appearance (A)"
        onClick={(e) => onAppearance(e.currentTarget)}
      >
        <Palette size={12} aria-hidden="true" />
      </button>
      {item.lk && (
        <span className="grid-edit-badges" aria-hidden="true">
          <Lock size={16} className="grid-edit-lock-badge" />
          Locked
        </span>
      )}
      {canRemove(item.i) && !item.lk && (
        <button
          type="button"
          className="grid-edit-remove"
          tabIndex={-1}
          aria-label={`Remove ${label}`}
          title={`Remove ${label} (Delete)`}
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </>
  );
}
