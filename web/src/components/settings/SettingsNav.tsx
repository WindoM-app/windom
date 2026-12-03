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

export function SettingsNav({ active, onChange }: SettingsNavProps) {
  return (
    <nav className="settings-nav" aria-label="Settings sections">
      {TABS.map((tab) => (
        <button
          type="button"
          key={tab}
          onClick={() => onChange(tab)}
          className={`settings-nav-btn ${active === tab ? 'active' : ''}`}
          aria-current={active === tab ? 'page' : undefined}
        >
          {LABELS[tab]}
        </button>
      ))}
    </nav>
  );
}
