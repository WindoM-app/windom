import { Link2, Unlink2 } from 'lucide-react';

interface Props {
  canGroup: boolean;
  canUngroup: boolean;
  onGroup: () => void;
  onUngroup: () => void;
}

/** Group the selected tiles so they move and lock together, or take their group apart; each shows only when it applies. */
export function GroupButtons({ canGroup, canUngroup, onGroup, onUngroup }: Props) {
  return (
    <>
      {canGroup && (
        <button
          type="button"
          className="grid-edit-btn grid-edit-group"
          data-variant="ghost"
          title="Group the selected widgets so they move and lock together"
          onClick={onGroup}
        >
          <Link2 size={14} aria-hidden="true" />
          Group
        </button>
      )}
      {canUngroup && (
        <button
          type="button"
          className="grid-edit-btn grid-edit-ungroup"
          data-variant="ghost"
          title="Take the selected group apart"
          onClick={onUngroup}
        >
          <Unlink2 size={14} aria-hidden="true" />
          Ungroup
        </button>
      )}
    </>
  );
}
