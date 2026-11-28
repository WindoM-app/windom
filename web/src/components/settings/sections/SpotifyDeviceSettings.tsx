import { useEffect, useState, type FormEvent } from 'react';
import { useSpotifyDeviceState } from '../../../hooks/useSpotifyAccess';
import { useSpotifyDevice } from '../../../hooks/useSpotifyDevice';
import { getAuthRedirectUrl } from '../../../lib/oauth-connection';
import { COPY_CONFIRM_DURATION_MS } from '../../../lib/timing-constants';
import { SpotifyLogo } from '../../spotify/SpotifyLogo';

/** Spotify signed in on this browser: no WindoM account needed. */
export function SpotifyDeviceSettings() {
  const device = useSpotifyDeviceState();
  const actions = useSpotifyDevice();

  if (!device) return null;
  return device.connected ? <SignedIn player={device.player} actions={actions} /> : <SignInForm actions={actions} />;
}

type Actions = ReturnType<typeof useSpotifyDevice>;

function SignInForm({ actions }: { actions: Actions }) {
  const { busy, error, clearError, loadClientId, signIn } = actions;
  const [clientId, setClientId] = useState('');
  const [copied, setCopied] = useState(false);
  const redirectUri = getAuthRedirectUrl();

  // An ID saved earlier saves the user a second trip to Spotify's dashboard.
  useEffect(() => {
    void loadClientId().then((saved) => setClientId((typed) => typed || saved));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);

  async function copy() {
    await navigator.clipboard.writeText(redirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), COPY_CONFIRM_DURATION_MS);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (clientId.trim()) void signIn(clientId.trim());
  }

  return (
    <form className="settings-group" onSubmit={submit} noValidate>
      <span className="settings-label">Controls and player on this device</span>
      <p className="settings-hint" style={{ marginBottom: '12px', lineHeight: '1.6' }}>
        No WindoM account needed: the sign-in stays in this browser. Playing music needs Spotify Premium and your own
        free Spotify app.
      </p>
      <ol className="settings-hint" style={{ paddingLeft: '18px', margin: '0 0 12px', lineHeight: '1.7' }}>
        <li>
          Create an app at{' '}
          <a
            href="https://developer.spotify.com/dashboard"
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--brand-spotify)' }}
          >
            developer.spotify.com/dashboard
          </a>
          .
        </li>
        <li>Add this Redirect URI to the app, then copy its Client ID here.</li>
      </ol>
      <div className="settings-row-with-btn spotify-embed-row" style={{ marginBottom: '8px' }}>
        <input
          type="text"
          readOnly
          spellCheck={false}
          autoComplete="off"
          aria-label="Redirect URI for this device"
          value={redirectUri}
          className="settings-input"
          dir="ltr"
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" className="settings-save-btn" onClick={() => void copy()}>
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <input
        type="text"
        placeholder="Spotify Client ID"
        spellCheck={false}
        autoComplete="off"
        aria-label="Spotify Client ID for this device"
        value={clientId}
        className="settings-input"
        style={{ marginBottom: '8px' }}
        dir="ltr"
        onChange={(e) => {
          setClientId(e.target.value);
          clearError();
        }}
      />
      {error && (
        <p className="integration-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="integration-connect-btn"
        disabled={busy || !clientId.trim()}
        style={{ width: '100%' }}
      >
        {busy ? 'Signing in…' : 'Sign in on this device'}
      </button>
    </form>
  );
}

function SignedIn({ player, actions }: { player: boolean; actions: Actions }) {
  const { busy, error, signOut, setPlayer } = actions;
  return (
    <div className="settings-group">
      <span className="settings-label">Spotify on this device</span>
      <div className="integration-card">
        <div className="integration-icon spotify">
          <SpotifyLogo size={21} />
        </div>
        <div className="integration-info">
          <div className="integration-name">Spotify</div>
          <div className="integration-status connected">Signed in</div>
        </div>
        <button type="button" className="integration-disconnect-btn" disabled={busy} onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
      <label className="visibility-row" style={{ cursor: 'pointer', marginTop: '12px' }}>
        <span className="visibility-row-label">Play music inside WindoM (Premium)</span>
        <span className="toggle-switch">
          <input type="checkbox" checked={player} disabled={busy} onChange={(e) => void setPlayer(e.target.checked)} />
          <span className="toggle-track">
            <span className="toggle-knob" />
          </span>
        </span>
      </label>
      <p className="settings-hint" style={{ marginTop: '4px', lineHeight: '1.6' }}>
        Turning this on asks Spotify for permission to play. Spotify also requires access to your account type and email
        for that; WindoM does not read or keep your email.
      </p>
      {error && (
        <p className="integration-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
