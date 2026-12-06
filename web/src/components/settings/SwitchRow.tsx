import type { ElementType } from 'react';

interface Props {
  label: string;
  Icon?: ElementType;
  /** A line under the label: why the switch is off, or what it does. */
  note?: string | null;
  /** When given, the note is a button that does this (jumps to where it is fixed). */
  onNote?: () => void;
  checked: boolean;
  onChange: (on: boolean) => void;
}

/** The one on/off row in Settings: the same switch for widgets, clock options and quotes. */
export function SwitchRow({ label, Icon, note, onNote, checked, onChange }: Props) {
  const control = (
    <label className="visibility-row-main">
      {Icon && (
        <span className="visibility-row-icon">
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        </span>
      )}
      <span className="visibility-row-label">
        {label}
        {note && !onNote && <span className="visibility-row-note">{note}</span>}
      </span>
      <span className="toggle-switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="toggle-track">
          <span className="toggle-knob" />
        </span>
      </span>
    </label>
  );
  // A note that does something is a button, and a button cannot sit inside the switch's label.
  return (
    <div className="visibility-row">
      {control}
      {note && onNote && (
        <button type="button" className="visibility-row-note visibility-row-link" onClick={onNote}>
          {note}
        </button>
      )}
    </div>
  );
}
