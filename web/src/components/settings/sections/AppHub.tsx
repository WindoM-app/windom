import { useSettings } from '../../../contexts/SettingsContext';
import { useSpotifyAccess } from '../../../hooks/useSpotifyAccess';
import { useGmailAvailable } from '../../../hooks/useServerFeatures';
import { SpotifyLogo } from '../../spotify/SpotifyLogo';

import type { AppId } from '../../../lib/apps';
import { CalendarIcon, FinanceIcon, GitHubIcon, GmailIcon, HistoryIcon, TodoIcon } from '../../ui/app-icons';
export type { AppId };

interface AppDef {
  id: AppId;
  label: string;
  icon: React.ReactNode;
  connected: (settings: ReturnType<typeof useSettings>['settings']) => boolean;
}

const APP_DEFS: AppDef[] = [
  {
    id: 'calendar',
    label: 'Calendar',
    icon: <CalendarIcon />,
    connected: (s) => s.integrations.calendar.connected,
  },
  {
    id: 'spotify',
    label: 'Spotify',
    icon: <SpotifyLogo size={24} />,
    connected: (s) => s.integrations.spotify.connected,
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: <FinanceIcon />,
    connected: (s) => s.integrations.finance.connected,
  },
  {
    id: 'gmail',
    label: 'Gmail',
    icon: <GmailIcon />,
    connected: (s) => s.integrations.gmail.connected,
  },
  {
    id: 'github',
    label: 'GitHub',
    icon: <GitHubIcon />,
    connected: (s) => s.integrations.github.connected,
  },
  {
    id: 'todo',
    label: 'Tasks',
    icon: <TodoIcon />,
    connected: (s) => s.general.showTodo,
  },
  {
    id: 'history',
    label: 'History',
    icon: <HistoryIcon />,
    connected: (s) => s.general.showHistory,
  },
];

interface AppHubProps {
  onOpenApp: (id: AppId) => void;
}

export function AppHub({ onOpenApp }: AppHubProps) {
  const { settings } = useSettings();
  const gmailAvailable = useGmailAvailable();
  // Spotify can also be signed in on this device, which settings do not record.
  const spotifySignedIn = useSpotifyAccess().source !== null;

  // A server with Gmail off cannot grant the scope, so the card would open a
  // panel whose only action is one that never completes.
  const apps = gmailAvailable ? APP_DEFS : APP_DEFS.filter((app) => app.id !== 'gmail');

  return (
    <div className="app-hub">
      <p className="settings-hint" style={{ marginBottom: '16px' }}>
        Choose an app to set it up or turn it off.
      </p>
      <div className="app-hub-grid">
        {apps.map((app) => {
          const isConnected = app.id === 'spotify' ? spotifySignedIn : app.connected(settings);
          return (
            <button key={app.id} type="button" className="app-hub-card" onClick={() => onOpenApp(app.id)}>
              <div className="app-hub-icon" aria-hidden="true">
                {app.icon}
                <span className={`app-hub-dot${isConnected ? ' connected' : ''}`} />
              </div>
              <span className="app-hub-name">{app.label}</span>
              <span className={`app-hub-status${isConnected ? ' connected' : ''}`}>{isConnected ? 'On' : 'Off'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
