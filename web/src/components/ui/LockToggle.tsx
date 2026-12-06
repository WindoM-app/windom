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
      aria-pressed={locked}
      disabled={disabled}
      title={locked ? 'Unlock the selected widgets' : 'Lock the selected widgets in place'}
      onClick={onToggle}
    >
      {locked ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
      {locked ? 'Unlock' : 'Lock'}
    </button>
  );
}
