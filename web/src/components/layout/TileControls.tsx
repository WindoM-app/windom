import { AlignCenter, AlignLeft, AlignRight, Palette } from 'lucide-react';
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
  /** Open the appearance editor from this button. */
  onAppearance: (anchor: HTMLElement) => void;
  onRemove: () => void;
}

/**
 * A tile's pointer controls in edit mode: the label, content alignment, appearance
 * and remove. Out of the tab order - the tile itself takes the keys (C centres,
 * A opens appearance, Delete removes) - and excluded from dragging by their class names.
 */
export function TileControls({ item, onAlign, onAppearance, onRemove }: Props) {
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
