import { Link2, Unlink2 } from 'lucide-react';

interface Props {
  canGroup: boolean;
  canUngroup: boolean;
  onGroup: () => void;
  onUngroup: () => void;
}

/** Group the selected tiles so they move and lock together, or take their group apart. */
export function GroupButtons({ canGroup, canUngroup, onGroup, onUngroup }: Props) {
  return (
    <>
      <button
        type="button"
        className="grid-edit-btn grid-edit-group"
        disabled={!canGroup}
        title="Group the selected widgets (Shift-click adds to the selection)"
        onClick={onGroup}
      >
        <Link2 size={14} aria-hidden="true" />
        Group
      </button>
      <button
        type="button"
        className="grid-edit-btn grid-edit-ungroup"
        disabled={!canUngroup}
        title="Take the selected group apart"
        onClick={onUngroup}
      >
        <Unlink2 size={14} aria-hidden="true" />
        Ungroup
      </button>
    </>
  );
}
