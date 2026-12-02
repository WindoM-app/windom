import { useEffect, useState, type SubmitEvent } from 'react';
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
  return device.connected ? <SignedIn player={device.player} actions={actions} /> : <SetUp actions={actions} />;
}

type Actions = ReturnType<typeof useSpotifyDevice>;

const CLIENT_ID = /^[0-9a-f]{32}$/i;
const STEPS = ['Create your Spotify app', 'Add the Redirect URI', 'Connect'];

/** Premium setup, one step at a time. Spotify requires each user to use their own app. */
function SetUp({ actions }: { actions: Actions }) {
  const { busy, error, clearError, loadClientId, signIn } = actions;
  const [step, setStep] = useState<number | null>(null);
  const [clientId, setClientId] = useState('');
  const [savedId, setSavedId] = useState('');
  const [badId, setBadId] = useState(false);
  const [copied, setCopied] = useState(false);
  const redirectUri = getAuthRedirectUrl();

  // An ID saved earlier saves the user a second trip to Spotify's dashboard.
  useEffect(() => {
    void loadClientId().then((saved) => {
      setSavedId(saved);
      setClientId((typed) => typed || saved);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);

  async function copy() {
    await navigator.clipboard.writeText(redirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), COPY_CONFIRM_DURATION_MS);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const id = clientId.trim();
    if (!CLIENT_ID.test(id)) return setBadId(true);
    void signIn(id);
  }

  if (step === null) {
    return (
      <div className="settings-group">
        <span className="settings-label">Have Spotify Premium?</span>
        <p className="settings-hint" style={{ marginBottom: '12px', lineHeight: '1.6' }}>
          Play full music inside WindoM with controls in the top bar. A one-time setup of about two minutes; no WindoM
          account needed.
        </p>
        <button
          type="button"
          className="integration-connect-btn"
          style={{ width: '100%' }}
          onClick={() => setStep(savedId ? 2 : 0)}
        >
          Set up Premium playback
        </button>
      </div>
    );
  }

  return (
    <form className="settings-group" onSubmit={submit} noValidate>
      <span className="settings-label">
        Step {step + 1} of {STEPS.length}: {STEPS[step]}
      </span>

      {step === 0 && (
        <>
          <p className="settings-hint" style={{ marginBottom: '12px', lineHeight: '1.6' }}>
            Open the dashboard, choose <b>Create app</b>, give it any name, and tick <b>Web API</b> and{' '}
            <b>Web Playback SDK</b>.
          </p>
          <a
            className="integration-connect-btn spotify-setup-link"
            href="https://developer.spotify.com/dashboard"
            target="_blank"
            rel="noreferrer"
          >
            Open Spotify dashboard
          </a>
        </>
      )}

      {step === 1 && (
        <>
          <p className="settings-hint" style={{ marginBottom: '8px', lineHeight: '1.6' }}>
            Copy this into your app&apos;s <b>Redirect URIs</b> box, press <b>Add</b>, then <b>Save</b>.
          </p>
          <div className="settings-row-with-btn spotify-embed-row">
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
        </>
      )}

      {step === 2 && (
        <>
          <p className="settings-hint" style={{ marginBottom: '8px', lineHeight: '1.6' }}>
            Paste your app&apos;s <b>Client ID</b>. Spotify will ask you to approve once. It requires access to your
            account type and email for playback; WindoM does not read or keep your email.
          </p>
          <input
            type="text"
            placeholder="Client ID"
            spellCheck={false}
            autoComplete="off"
            aria-label="Spotify Client ID for this device"
            aria-invalid={badId}
            value={clientId}
            className="settings-input"
            style={{ marginBottom: '8px' }}
            dir="ltr"
            onChange={(e) => {
              setClientId(e.target.value);
              setBadId(false);
              clearError();
            }}
          />
          {(badId || error) && (
            <p className="integration-error" role="alert">
              {badId ? 'A Client ID is 32 letters and digits. Copy it from your app, not the Client secret.' : error}
            </p>
          )}
        </>
      )}

      <div className="spotify-setup-nav">
        <button type="button" className="auth-required-link" onClick={() => setStep(step ? step - 1 : null)}>
          Back
        </button>
        {step < 2 ? (
          // Keyed apart from the submit button, so a press cannot submit as the step changes.
          <button key="next" type="button" className="integration-connect-btn" onClick={() => setStep(step + 1)}>
            Next
          </button>
        ) : (
          <button key="connect" type="submit" className="integration-connect-btn" disabled={busy || !clientId.trim()}>
            {busy ? 'Connecting…' : 'Connect and play'}
          </button>
        )}
      </div>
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
