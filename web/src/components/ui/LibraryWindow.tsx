import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { remeasureGlass, useLiquidGlass } from '../../hooks/useLiquidGlass';

/**
 * How long to wait for the exit transition before closing anyway: the exit's
 * duration (a plain fade under reduced motion) plus a margin. transitionend
 * never fires when nothing transitions - jsdom, a hidden tab, a browser
 * without discrete transitions - so the timer is the guarantee, the event
 * only the shortcut.
 */
function exitTimeout(dialog: HTMLDialogElement): number {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = Number.parseFloat(getComputedStyle(dialog).getPropertyValue(reduced ? '--dur-fade' : '--dur-lg-out'));
  const fallback = reduced ? 150 : 240;
  return (Number.isFinite(ms) ? ms : fallback) + 100;
}

/**
 * The state of a big window (the music library, the templates): a modal dialog
 * that opens on mount, and whose every way out plays the same exit before
 * `onClose` unmounts it. Pass the result to `<LibraryWindow>`.
 */
export function useLibraryWindow(onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const doneRef = useRef(false);
  const exitRef = useRef<() => void>(undefined);

  // Opened before the glass registers, so the pane is measured in the top
  // layer rather than as a display: none dialog.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  useLiquidGlass<HTMLDialogElement>('panel', dialogRef);
  useEffect(() => () => exitRef.current?.(), []);

  // The end of the exit: close() hands focus back to whatever opened the
  // window, then the parent unmounts it.
  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    onClose();
  }, [onClose]);

  // Every way out - the × button, Escape, the backdrop, a choice made inside -
  // comes through here, so each one plays the same exit.
  const requestClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (closingRef.current) return;
    closingRef.current = true;
    if (!dialog?.open) return finish();
    setClosing(true);
    const end = () => {
      dialog.removeEventListener('transitionend', onEnd);
      window.clearTimeout(timer);
      exitRef.current = undefined;
    };
    const onEnd = (e: Event) => {
      // Only the pane's own fade: children, ::backdrop and the glass rim's
      // ::before fire transitionend here too.
      if (
        e.target !== dialog ||
        (e as TransitionEvent).pseudoElement ||
        (e as TransitionEvent).propertyName !== 'opacity'
      )
        return;
      end();
      finish();
    };
    const timer = window.setTimeout(() => {
      end();
      finish();
    }, exitTimeout(dialog));
    dialog.addEventListener('transitionend', onEnd);
    exitRef.current = end;
  }, [finish]);

  return { dialogRef, closing, requestClose, finish };
}

interface Props {
  win: ReturnType<typeof useLibraryWindow>;
  /** The window's own class, besides the shell's. */
  className: string;
  title: string;
  closeLabel: string;
  icon: ReactNode;
  children: ReactNode;
}

/** The shell itself: the glass pane, its header with the close button, and the body under it. */
export function LibraryWindow({ win, className, title, closeLabel, icon, children }: Props) {
  const titleId = useId();
  const { dialogRef, closing, requestClose, finish } = win;
  return (
    <dialog
      ref={dialogRef}
      className={`library-window ${className} glass-panel`}
      aria-labelledby={titleId}
      data-closing={closing || undefined}
      onCancel={(e) => {
        // Escape: the same animated exit instead of the browser's instant one.
        e.preventDefault();
        requestClose();
      }}
      // Closed by the browser itself (a second Escape it will not let us
      // cancel): nothing left to animate.
      onClose={finish}
      onTransitionEnd={(e) => {
        // The open has settled: re-align the rim with where the pane ended up.
        if (e.target === e.currentTarget && !closing && e.propertyName === 'translate') remeasureGlass();
      }}
      // A press on the backdrop lands on the dialog itself.
      onClick={(e) => e.target === e.currentTarget && requestClose()}
    >
      <div className="library-window-body">
        <header className="library-window-header">
          {icon}
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="library-window-close" onClick={requestClose} aria-label={closeLabel}>
            ×
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
