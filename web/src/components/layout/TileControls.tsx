import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import { WIDGETS, alignFor, type Align, type GridItem } from '../../lib/dashboard-grid';
import { canRemove } from '../../lib/widget-visibility';

const ALIGN_CONTROLS: { a: Align; label: string; Icon: typeof AlignLeft }[] = [
  { a: 'start', label: 'Content to the start', Icon: AlignLeft },
  { a: 'center', label: 'Content centred', Icon: AlignCenter },
  { a: 'end', label: 'Content to the end', Icon: AlignRight },
];

interface Props {
  item: GridItem;
  onAlign: (a: Align) => void;
  onRemove: () => void;
}

/**
 * A tile's pointer controls in edit mode: the label, content alignment and
 * remove. Out of the tab order - the tile itself takes the keys (C centres,
 * Delete removes) - and excluded from dragging by their class names.
 */
export function TileControls({ item, onAlign, onRemove }: Props) {
  const { label } = WIDGETS[item.i];
  return (
    <>
      <span className="grid-edit-label" aria-hidden="true">
        {label}
      </span>
      <span className="grid-edit-align" role="group" aria-label={`${label} content`}>
        {ALIGN_CONTROLS.map(({ a, label: name, Icon }) => (
          <button
            key={a}
            type="button"
            tabIndex={-1}
            aria-label={name}
            title={name}
            aria-pressed={alignFor(item) === a}
            onClick={() => onAlign(a)}
          >
            <Icon size={12} aria-hidden="true" />
          </button>
        ))}
      </span>
      {canRemove(item.i) && (
        <button
          type="button"
          className="grid-edit-remove"
          tabIndex={-1}
          aria-label={`Remove ${label}`}
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </>
  );
}
