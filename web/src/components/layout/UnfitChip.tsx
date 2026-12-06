import { useEffect, useId, useRef, useState } from 'react';
import { WIDGETS, type WidgetId } from '../../lib/dashboard-grid';
import { LAYOUT_EVENT } from '../../lib/settings-events';

/**
 * A small note beside the layout button when this window cannot show widgets that are on
 * (a narrow window uses a smaller grid, #662). It opens the list, with a way to the editor.
 */
export function UnfitChip({ ids }: { ids: readonly WidgetId[] }): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: PointerEvent) => root.current?.contains(e.target as Node) || setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  if (ids.length === 0) return null;
  const text = `${ids.length} ${ids.length === 1 ? "widget doesn't" : "widgets don't"} fit this window`;
  return (
    <div className="unfit" ref={root}>
      {open && (
        <div id={listId} className="unfit-list" role="group" aria-label="Widgets that do not fit">
          <ul>
            {ids.map((id) => (
              <li key={id}>{WIDGETS[id].label}</li>
            ))}
          </ul>
          <button
            type="button"
            className="unfit-edit"
            onClick={() => {
              setOpen(false);
              document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT));
            }}
          >
            Arrange widgets
          </button>
        </div>
      )}
      <button
        type="button"
        className="unfit-chip"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${text}. Show which`}
        onClick={() => setOpen((o) => !o)}
      >
        {text}
      </button>
    </div>
  );
}
