import { useAuth } from '../../../contexts/AuthContext';
import { useSettings } from '../../../contexts/SettingsContext';
import { useOAuthConnection } from '../../../hooks/useOAuthConnection';
import { GOOGLE_GMAIL_OAUTH } from '../../../lib/google-oauth';
import { mapIntegrationError } from '../../../lib/oauth-connection';
import { GmailIcon } from '../../ui/app-icons';
import { ConnectCard, SignInToConnect } from '../ConnectCard';

export function GmailSettings() {
  const { user } = useAuth();
  const { settings, update } = useSettings();
  const { gmail, calendar } = settings.integrations;
  // One Google integration: the Gmail scopes include Calendar's, and unlinking removes both.
  const setGoogleConnected = (connected: boolean) =>
    update('integrations', {
      gmail: { ...gmail, connected },
      calendar: { ...calendar, connected },
    });
  const {
    busy,
    error,
    connect: connectGmail,
    disconnect: disconnectGmail,
  } = useOAuthConnection({
    provider: GOOGLE_GMAIL_OAUTH,
    onConnected: () => setGoogleConnected(true),
    onDisconnected: () => setGoogleConnected(false),
    mapConnectError: mapIntegrationError,
    disconnectFailedMessage: 'Failed to disconnect Gmail',
  });

  if (!user)
    return <SignInToConnect name="Gmail" icon={<GmailIcon size={20} />} iconBackground="var(--brand-gmail-tint)" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <ConnectCard
          name="Gmail"
          icon={<GmailIcon size={20} />}
          iconBackground="var(--brand-gmail-tint)"
          connected={gmail.connected}
          busy={busy}
          onConnect={() => void connectGmail()}
          onDisconnect={() => void disconnectGmail()}
          error={error}
        />
      </div>

      {!gmail.connected && calendar.connected && (
        <div className="auth-required-notice">
          <p>
            Your Google account is connected for Calendar but doesn&apos;t include Gmail access. Click{' '}
            <strong>Connect</strong> above to grant Gmail permission (you&apos;ll see a Google consent screen).
          </p>
        </div>
      )}

      {gmail.connected && (
        <div className="settings-group">
          <label className="settings-label">Sidebar</label>
          <label className="visibility-row" style={{ cursor: 'pointer' }}>
            <span className="visibility-row-label">Show Gmail in sidebar</span>
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={gmail.show}
                onChange={(e) => void update('integrations', { gmail: { ...gmail, show: e.target.checked } })}
              />
              <span className="toggle-track">
                <span className="toggle-knob" />
              </span>
            </label>
          </label>
        </div>
      )}
    </div>
  );
}
