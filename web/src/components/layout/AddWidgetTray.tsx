import { Plus } from 'lucide-react';
import { useState } from 'react';
import { WIDGETS, type WidgetId } from '../../lib/dashboard-grid';
import { HIDDEN_NOTE, type HiddenReason } from '../../lib/widget-visibility';

interface Props {
  /** Optional widgets that could go on the grid (sidebar sections, search). */
  addable: WidgetId[];
  /** Widgets off the grid for now, and why. */
  waiting: [WidgetId, HiddenReason][];
  onAdd: (id: WidgetId) => void;
}

function TrayItem({ id, note, onAdd }: { id: WidgetId; note: string; onAdd: (id: WidgetId) => void }) {
  return (
    <li>
      <button type="button" className="grid-edit-tray-item" onClick={() => onAdd(id)}>
        <span>{WIDGETS[id].label}</span>
        <span className="grid-edit-tray-note">{note}</span>
      </button>
    </li>
  );
}

/** Edit mode's "Add a widget" button and the tray it opens. */
export function AddWidgetTray({ addable, waiting, onAdd }: Props) {
  const [open, setOpen] = useState(false);
  const nothing = addable.length === 0 && waiting.length === 0;
  const add = (id: WidgetId) => {
    setOpen(false);
    onAdd(id);
  };

  return (
    <div className="grid-edit-add">
      <button
        type="button"
        className="grid-edit-btn"
        data-variant="secondary"
        aria-expanded={open}
        aria-controls="grid-edit-tray"
        aria-disabled={nothing}
        title={nothing ? 'Every widget is already on the grid' : undefined}
        onClick={() => !nothing && setOpen((o) => !o)}
      >
        <Plus size={14} aria-hidden="true" />
        Add a widget
      </button>
      {open && (
        <div id="grid-edit-tray" className="grid-edit-tray glass-panel">
          {addable.length > 0 && (
            <ul aria-label="Widgets to add">
              {addable.map((id) => (
                <TrayItem key={id} id={id} note={id === 'search' ? 'New' : 'In the sidebar now'} onAdd={add} />
              ))}
            </ul>
          )}
          {waiting.length > 0 && (
            <>
              <h2 className="grid-edit-tray-heading" id="grid-edit-hidden">
                Hidden
              </h2>
              <ul aria-labelledby="grid-edit-hidden">
                {waiting.map(([id, reason]) => (
                  <TrayItem key={id} id={id} note={HIDDEN_NOTE[reason]} onAdd={add} />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
