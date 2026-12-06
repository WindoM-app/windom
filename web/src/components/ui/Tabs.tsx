import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useThumb } from './useThumb';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
}

interface TabsProps<T extends string> {
  tabs: readonly TabItem<T>[];
  selected: T;
  onSelect: (id: T) => void;
  /** The tablist's accessible name. */
  label: string;
  /** The selected tab's panel. Only that one is rendered. */
  children: (id: T) => ReactNode;
  /** Hide the text labels (they stay the tabs' accessible names). */
  iconOnly?: boolean;
  /** A recessed track with one sliding thumb under the selected tab, in place of a pill per tab. */
  track?: boolean;
  className?: string;
  panelClassName?: string;
}

/**
 * Tabs per the W3C APG pattern, with automatic activation: one tab stop (the
 * selected tab), arrows move along the row and wrap, Home/End jump to the
 * ends, and moving focus selects. Only the selected panel is mounted.
 */
export function Tabs<T extends string>({
  tabs,
  selected,
  onSelect,
  label,
  children,
  iconOnly = false,
  track = false,
  className,
  panelClassName,
}: TabsProps<T>) {
  const base = useId();
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const list = useThumb<HTMLDivElement>(selected);
  const tabId = (id: T) => `${base}-tab-${id}`;
  const panelId = (id: T) => `${base}-panel-${id}`;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const current = tabs.findIndex((t) => t.id === selected);
    // In a right-to-left page the row runs the other way, and so do the arrows.
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next: number;
    if (e.key === forward) next = (current + 1) % tabs.length;
    else if (e.key === back) next = (current - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else return;
    e.preventDefault();
    const id = tabs[next].id;
    onSelect(id);
    refs.current.get(id)?.focus();
  }

  return (
    <>
      <div
        ref={list}
        role="tablist"
        tabIndex={-1}
        aria-label={label}
        aria-orientation="horizontal"
        className={`tabs ${iconOnly ? 'tabs-icon-only' : ''} ${track ? 'tabs-track' : ''} ${className ?? ''}`}
        onKeyDown={onKeyDown}
      >
        {track && <span className="seg-thumb" aria-hidden="true" />}
        {tabs.map((tab) => {
          const isSelected = tab.id === selected;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                if (el) refs.current.set(tab.id, el);
                else refs.current.delete(tab.id);
              }}
              type="button"
              role="tab"
              id={tabId(tab.id)}
              className="tab"
              aria-selected={isSelected}
              data-on={isSelected}
              // Only the selected panel exists, so only its tab can point at one.
              aria-controls={isSelected ? panelId(tab.id) : undefined}
              tabIndex={isSelected ? 0 : -1}
              title={iconOnly ? tab.label : undefined}
              onClick={() => onSelect(tab.id)}
            >
              {tab.icon}
              <span className={iconOnly ? 'sr-only' : 'tab-label'}>{tab.label}</span>
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={panelId(selected)}
        aria-labelledby={tabId(selected)}
        tabIndex={0}
        className={panelClassName}
      >
        {children(selected)}
      </div>
    </>
  );
}
