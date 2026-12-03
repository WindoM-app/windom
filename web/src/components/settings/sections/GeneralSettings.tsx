import { useId } from 'react';
import { PanelRight, PanelLeft } from 'lucide-react';
import { useSettings } from '../../../contexts/SettingsContext';
import { useAuth } from '../../../contexts/AuthContext';

interface Props {
  onReset: () => void;
}

export function GeneralSettings({ onReset }: Props) {
  const { settings, update } = useSettings();
  const { user } = useAuth();
  const nameId = useId();
  return (
    <div>
      {!user && (
        <div className="settings-group">
          <label htmlFor={nameId} className="settings-label">
            Your Name:
          </label>
          <input
            id={nameId}
            type="text"
            aria-label="Your name"
            value={settings.general.userName}
            placeholder="Friend"
            onChange={(e) => update('general', { userName: e.target.value || 'Friend' })}
            className="settings-input glass-input"
          />
        </div>
      )}

      <div className="settings-group">
        <span className="settings-section-heading settings-label">Open tabs panel</span>
        <p className="settings-hint">A list of your open tabs that slides in from the edge of the window.</p>
        <div role="group" aria-label="Open tabs panel side" className="segmented-control">
          <button
            type="button"
            className={`segmented-btn${settings.general.sidebarSide === 'left' ? ' active' : ''}`}
            aria-pressed={settings.general.sidebarSide === 'left'}
            onClick={() => update('general', { sidebarSide: 'left' })}
          >
            <PanelLeft size={14} strokeWidth={1.8} />
            Left
          </button>
          <button
            type="button"
            className={`segmented-btn${settings.general.sidebarSide === 'right' ? ' active' : ''}`}
            aria-pressed={settings.general.sidebarSide === 'right'}
            onClick={() => update('general', { sidebarSide: 'right' })}
          >
            <PanelRight size={14} strokeWidth={1.8} />
            Right
          </button>
        </div>
        <span className="settings-hint">Point at that edge of the window to open it.</span>
      </div>

      <div className="settings-group">
        <button type="button" onClick={onReset} className="settings-reset-btn" style={{ width: '100%' }}>
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
