import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

/** Reset behind a confirm: a small dialog above the button, Cancel focused, Escape closes it (and only it). */
export function ResetButton({ onReset, changed }: { onReset: () => void; changed: boolean }) {
  const [asking, setAsking] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) cancel.current?.focus();
  }, [asking]);
  const close = () => {
    setAsking(false);
    opener.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  return (
    <div className="grid-edit-reset" onKeyDown={onKeyDown}>
      <button
        type="button"
        ref={opener}
        className="grid-edit-btn"
        data-variant="ghost"
        aria-haspopup="dialog"
        aria-expanded={asking}
        aria-disabled={!changed}
        title={
          changed
            ? 'Put every widget back in its default place'
            : 'Nothing to reset: the widgets are in their default places'
        }
        onClick={() => changed && setAsking(true)}
      >
        <RotateCcw size={14} aria-hidden="true" />
        Reset
      </button>
      {asking && changed && (
        <div className="grid-edit-confirm glass-panel" role="alertdialog" aria-label="Reset layout">
          <p>Put every widget back in its default place?</p>
          <div className="grid-edit-confirm-actions">
            <button type="button" ref={cancel} className="grid-edit-btn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="grid-edit-btn grid-edit-danger"
              onClick={() => {
                setAsking(false);
                onReset();
              }}
            >
              Reset layout
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
