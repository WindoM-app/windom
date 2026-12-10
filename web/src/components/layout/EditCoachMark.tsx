import { useEffect, useState } from 'react';
import { localStore } from '../../lib/chrome-storage';

const KEY = 'windom_edit_coach_dismissed';

/** Shown once, the first time edit mode opens; dismissing it is remembered on this device (#662). */
export function EditCoachMark(): React.ReactElement | null {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let live = true;
    void localStore.get<boolean>(KEY, false).then((done) => live && setShow(!done));
    return () => {
      live = false;
    };
  }, []);

  if (!show) return null;
  return (
    <div className="coach-mark" role="note">
      <p>Drag to move, drag a side or corner to resize, click two tiles with Shift to group.</p>
      <button
        type="button"
        onClick={() => {
          setShow(false);
          void localStore.set(KEY, true);
        }}
      >
        Got it
      </button>
    </div>
  );
}
