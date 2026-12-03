import { forwardRef, useEffect, useRef } from 'react';

export interface MenuAction<Id extends string = string> {
  id: Id;
  label: string;
  disabled?: boolean;
  danger?: boolean;
}

interface Props {
  /** Names the menu: "Options for GitHub". */
  label: string;
  actions: MenuAction[];
  onSelect: (id: string) => void;
  /** Focus the first item: the menu was opened from the keyboard. */
  focusFirst: boolean;
  onClosed: () => void;
}

/**
 * A link's options menu (#dock). A `popover="auto"` element in the top layer,
 * placed under its trigger by CSS anchor positioning (the trigger is passed as
 * `source` to showPopover, which makes it the implicit anchor), so the grid
 * tile cannot clip it. APG menu keys: arrows, Home/End, Escape; Tab leaves.
 */
export const LinkMenu = forwardRef<HTMLDivElement, Props>(function LinkMenu(
  { label, actions, onSelect, focusFirst, onClosed },
  ref,
) {
  const listRef = useRef<HTMLDivElement>(null);
  const items = () => [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
  const enabled = () => items().filter((b) => b.getAttribute('aria-disabled') !== 'true');

  useEffect(() => {
    if (!focusFirst) return;
    listRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [focusFirst, label]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const list = enabled();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at < 0 ? -1 : at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(-1);
    else return;
    event.preventDefault();
  };

  return (
    <div
      ref={ref}
      popover="auto"
      className="dock-menu glass-panel"
      onToggle={(e) => {
        if ((e.nativeEvent as ToggleEvent).newState === 'closed') onClosed();
      }}
    >
      <div ref={listRef} role="menu" tabIndex={-1} aria-label={label} onKeyDown={onKeyDown}>
        {actions.map((a) => (
          <button
            key={a.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`dock-menu-item${a.danger ? ' danger' : ''}`}
            aria-disabled={a.disabled || undefined}
            onPointerMove={(e) => e.currentTarget.focus({ focusVisible: false } as FocusOptions)}
            onClick={() => {
              if (!a.disabled) onSelect(a.id);
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
});
