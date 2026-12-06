import { useLayoutEffect, useRef } from 'react';

/**
 * The sliding thumb of a track (Segmented, pill Tabs). The track holds the
 * options; the chosen one carries `data-on`. This measures it and writes
 * `--thumb-x` / `--thumb-w` on the track, which the CSS turns into a
 * translateX and a width, so the thumb slides from wherever it is (an
 * interrupted slide simply retargets). With no chosen option the track is
 * marked `data-thumb="none"` and the thumb fades out. Re-measured when the
 * track resizes, so a popover opening or a wider font keeps it true.
 */
export function useThumb<T extends HTMLElement>(chosen: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const track = ref.current;
    if (!track) return;
    const place = () => {
      const on = track.querySelector<HTMLElement>('[data-on="true"]');
      if (!on) {
        track.dataset.thumb = 'none';
        return;
      }
      delete track.dataset.thumb;
      track.style.setProperty('--thumb-x', `${on.offsetLeft}px`);
      track.style.setProperty('--thumb-w', `${on.offsetWidth}px`);
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(place);
    watch.observe(track);
    return () => watch.disconnect();
  }, [chosen]);
  return ref;
}
