import type { KeyboardEvent } from 'react';

const TABS = ['general', 'layout', 'clock', 'background', 'weather', 'quotes', 'links', 'apps', 'account'] as const;
export type SettingsTab = (typeof TABS)[number];

const LABELS: Record<SettingsTab, string> = {
  general: 'General',
  layout: 'Layout',
  clock: 'Clock',
  background: 'Background',
  weather: 'Weather',
  quotes: 'Quotes',
  links: 'Links',
  apps: 'Apps',
  account: 'Account',
};

interface SettingsNavProps {
  active: SettingsTab;
  onChange: (tab: SettingsTab) => void;
}

/**
 * One tab stop (the current section); Up/Down, Home and End move between the
 * rest, as in a list box. Enter or Space opens the focused one.
 */
export function SettingsNav({ active, onChange }: SettingsNavProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const edge = { Home: 0, End: TABS.length - 1 }[event.key];
    if (step === undefined && edge === undefined) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.settings-nav-btn')];
    const here = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = edge ?? (Math.max(here, 0) + (step ?? 0) + TABS.length) % TABS.length;
    buttons[next]?.focus();
  };

  return (
    <nav className="settings-nav" aria-label="Settings sections" onKeyDown={onKeyDown}>
      {TABS.map((tab) => (
        <button
          type="button"
          key={tab}
          onClick={() => onChange(tab)}
          className={`settings-nav-btn ${active === tab ? 'active' : ''}`}
          aria-current={active === tab ? 'page' : undefined}
          tabIndex={active === tab ? 0 : -1}
        >
          {LABELS[tab]}
        </button>
      ))}
      <p className="settings-nav-hint">
        <kbd>Esc</kbd> closes
      </p>
    </nav>
  );
}
