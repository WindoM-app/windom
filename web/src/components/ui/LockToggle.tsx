import { Lock, LockOpen } from 'lucide-react';

interface Props {
  locked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

/** Lock or unlock the selected tiles: a locked tile cannot be moved, resized or removed. */
export function LockToggle({ locked, disabled, onToggle }: Props) {
  return (
    <button
      type="button"
      className="grid-edit-btn grid-edit-lock"
      data-variant="ghost"
      aria-pressed={locked}
      aria-disabled={disabled}
      title={
        disabled
          ? 'Select a widget to lock it in place'
          : locked
            ? 'Unlock the selected widgets'
            : 'Lock the selected widgets in place'
      }
      onClick={() => !disabled && onToggle()}
    >
      {locked ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
      {locked ? 'Unlock' : 'Lock'}
    </button>
  );
}
