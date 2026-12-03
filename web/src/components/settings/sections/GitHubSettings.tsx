import { useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { useSettings } from '../../../contexts/SettingsContext';
import { apiPost, apiFetch } from '../../../lib/api';
import { GitHubIcon } from '../../ui/app-icons';
import { ConnectCard, SignInToConnect } from '../ConnectCard';

export function GitHubSettings() {
  const { user } = useAuth();
  const { settings, update } = useSettings();
  const { github } = settings.integrations;
  const [busy, setBusy] = useState(false);
  const [pat, setPat] = useState('');
  const [error, setError] = useState('');

  async function connectGitHub() {
    if (!pat.trim()) {
      setError('Please enter a Personal Access Token.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await apiPost('/integrations/github/pat', { pat: pat.trim() });
      setPat('');
      await update('integrations', { github: { ...github, connected: true } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      if (/invalid pat|invalid.*token|401/i.test(msg)) {
        setError('Invalid token. Make sure the PAT has the notifications and repo scopes.');
      } else if (/network|fetch|connection/i.test(msg)) {
        setError('Connection failed. Check your internet and try again.');
      } else {
        setError(msg || 'Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function disconnectGitHub() {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch('/integrations/github', { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to disconnect GitHub');
      await update('integrations', { github: { ...github, connected: false } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setBusy(false);
    }
  }

  if (!user)
    return <SignInToConnect name="GitHub" icon={<GitHubIcon size={20} />} iconBackground="var(--tile-neutral)" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <ConnectCard
          name="GitHub"
          icon={<GitHubIcon size={20} />}
          iconBackground="var(--tile-neutral)"
          connected={github.connected}
          busy={busy}
          onDisconnect={disconnectGitHub}
          error={error}
        />
      </div>

      {!github.connected && (
        <div className="settings-group">
          <span className="settings-label">Personal Access Token</span>
          <p className="settings-hint" style={{ marginBottom: '8px' }}>
            Create a{' '}
            <a
              href="https://github.com/settings/tokens/new?scopes=notifications,repo&description=WindoM"
              target="_blank"
              rel="noreferrer"
              className="auth-required-link"
            >
              Classic PAT
            </a>{' '}
            with <code>notifications</code> and <code>repo</code> scopes.
          </p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="password"
              className="settings-input"
              placeholder="ghp_..."
              aria-label="GitHub personal access token"
              value={pat}
              onChange={(e) => setPat(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void connectGitHub();
              }}
              disabled={busy}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="integration-connect-btn"
              disabled={busy || !pat.trim()}
              onClick={() => void connectGitHub()}
            >
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </div>
        </div>
      )}

      {github.connected && (
        <div className="settings-group">
          <span className="settings-label">Sidebar</span>
          <label className="visibility-row" style={{ cursor: 'pointer' }}>
            <span className="visibility-row-label">Show GitHub in sidebar</span>
            <span className="toggle-switch">
              <input
                type="checkbox"
                checked={github.show}
                onChange={(e) => void update('integrations', { github: { ...github, show: e.target.checked } })}
              />
              <span className="toggle-track">
                <span className="toggle-knob" />
              </span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
}
