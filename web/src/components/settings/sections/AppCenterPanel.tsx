import { useRef } from 'react';
import { X } from 'lucide-react';
import { useModalFocus } from '../../../hooks/useModalFocus';
import type { AppId } from './AppHub';
import { CalendarSettings } from './CalendarSettings';
import { SpotifySettings } from './SpotifySettings';
import { FinanceSettings } from './FinanceSettings';
import { TodoAppSettings } from './TodoAppSettings';
import { HistoryAppSettings } from './HistoryAppSettings';
import { GmailSettings } from './GmailSettings';
import { GitHubSettings } from './GitHubSettings';
import { SpotifyLogo } from '../../spotify/SpotifyLogo';
import { CalendarIcon, FinanceIcon, GitHubIcon, GmailIcon, HistoryIcon, TodoIcon } from '../../ui/app-icons';

const APP_LABELS: Record<AppId, string> = {
  calendar: 'Calendar',
  spotify: 'Spotify',
  finance: 'Finance',
  gmail: 'Gmail',
  github: 'GitHub',
  todo: 'Tasks',
  history: 'History',
};

const APP_ICONS: Record<AppId, React.ReactNode> = {
  calendar: <CalendarIcon size={20} />,
  spotify: <SpotifyLogo size={21} />,
  finance: <FinanceIcon size={20} />,
  gmail: <GmailIcon size={20} />,
  github: <GitHubIcon size={20} />,
  todo: <TodoIcon size={20} />,
  history: <HistoryIcon size={20} />,
};

interface AppCenterPanelProps {
  appId: AppId;
  onClose: () => void;
}

export function AppCenterPanel({ appId, onClose }: AppCenterPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  // Escape is also handled by SettingsPanel (it closes the app centre first);
  // useModalFocus adds the focus move-in, the Tab wrap and the focus return.
  useModalFocus(panelRef, onClose);

  return (
    <>
      <div className="app-center-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="app-center-panel glass-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`${APP_LABELS[appId]} settings`}
        tabIndex={-1}
      >
        <div className="app-center-header">
          <div className="app-center-title">
            <span className="app-center-icon">{APP_ICONS[appId]}</span>
            <span className="app-center-name">{APP_LABELS[appId]}</span>
          </div>
          <button type="button" className="app-center-close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="app-center-body">
          {appId === 'calendar' && <CalendarSettings />}
          {appId === 'spotify' && <SpotifySettings />}
          {appId === 'finance' && <FinanceSettings />}
          {appId === 'gmail' && <GmailSettings />}
          {appId === 'github' && <GitHubSettings />}
          {appId === 'todo' && <TodoAppSettings />}
          {appId === 'history' && <HistoryAppSettings />}
        </div>
      </div>
    </>
  );
}
