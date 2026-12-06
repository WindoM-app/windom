import { useId } from 'react';
import { useConfirm } from '../ConfirmDialog';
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
  const { ask, dialog } = useConfirm();

  const askReset = async () => {
    const ok = await ask({
      title: 'Reset everything?',
      confirmLabel: 'Reset everything',
      danger: true,
      body: (
        <>
          <p>This cannot be undone. You will lose:</p>
          <ul>
            <li>Your widget layout and every template you saved</li>
            <li>All settings: clock, weather, background, quick links</li>
            <li>API keys and the Spotify link kept on this device</li>
          </ul>
          <p>You stay signed in, and your connected accounts stay connected.</p>
        </>
      ),
    });
    if (ok) onReset();
  };

  return (
    <div>
      {dialog}
      {user ? (
        <div className="settings-group">
          <span className="settings-label">Your name</span>
          <p className="settings-readonly">{user.name}</p>
          <span className="settings-hint">Taken from your account. Change it under Account.</span>
        </div>
      ) : (
        <div className="settings-group">
          <label htmlFor={nameId} className="settings-label">
            Your name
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

      <div className="settings-group settings-danger">
        <h3 className="settings-section-heading">Danger zone</h3>
        <p className="settings-hint">Puts the layout, templates and every setting back to how WindoM first looked.</p>
        <button type="button" onClick={() => void askReset()} className="settings-btn settings-btn-danger-outline">
          Reset to defaults…
        </button>
      </div>
    </div>
  );
}
