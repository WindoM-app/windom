import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  /** The action cannot be undone: the confirm button reads as destructive. */
  danger?: boolean;
}

interface DialogProps extends ConfirmOptions {
  onSettle: (ok: boolean) => void;
}

/**
 * The one confirm in Settings. It sits over the panel, Cancel is focused (so a
 * stray Enter is safe), Tab cycles between its two buttons, Escape cancels and
 * only cancels, and focus returns to whatever opened it.
 */
function ConfirmDialog({ title, body, confirmLabel, danger, onSettle }: DialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    return () => opener?.focus?.();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      // Also inside a modal <dialog>: without this the same Escape would close that dialog.
      event.preventDefault();
      onSettle(false);
    } else if (event.key === 'Tab') {
      const buttons = [...(root.current?.querySelectorAll<HTMLElement>('button') ?? [])];
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  return (
    <div className="settings-confirm-scrim" onKeyDown={onKeyDown}>
      <div
        ref={root}
        className="settings-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
      >
        <h3 id={titleId} className="settings-confirm-title">
          {title}
        </h3>
        <div id={bodyId} className="settings-confirm-body">
          {body}
        </div>
        <div className="settings-confirm-actions">
          <button type="button" ref={cancel} className="settings-btn" onClick={() => onSettle(false)}>
            Cancel
          </button>
          <button
            type="button"
            className={`settings-btn${danger ? ' settings-btn-danger' : ' settings-btn-primary'}`}
            onClick={() => onSettle(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** `ask(options)` resolves true when confirmed; render `dialog` once, anywhere inside the panel. */
export function useConfirm() {
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const ask = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    [],
  );
  const settle = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  const dialog = pending ? <ConfirmDialog {...pending} onSettle={settle} /> : null;
  return { ask, dialog };
}
