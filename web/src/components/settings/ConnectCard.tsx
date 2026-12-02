import type { ReactNode } from 'react';
import { SETTINGS_EVENT } from '../../lib/settings-events';

interface ConnectCardProps {
  name: string;
  icon: ReactNode;
  /** The tile behind the icon: a modifier class (`google`, `spotify`) or a background colour. */
  iconClass?: string;
  iconBackground?: string;
  connected: boolean;
  busy?: boolean;
  /** Without it, a disconnected card has no button (GitHub connects with a token form below the card). */
  onConnect?: () => void;
  /** Without it, a connected card has no button. */
  onDisconnect?: () => void;
  error?: string | null;
}

/** An integration's status card in Settings: its icon and name, connected or not, and the one action. */
export function ConnectCard({
  name,
  icon,
  iconClass,
  iconBackground,
  connected,
  busy = false,
  onConnect,
  onDisconnect,
  error,
}: ConnectCardProps) {
  return (
    <>
      <div className="integration-card">
        <div
          className={['integration-icon', iconClass].filter(Boolean).join(' ')}
          style={iconBackground ? { background: iconBackground } : undefined}
        >
          {icon}
        </div>
        <div className="integration-info">
          <div className="integration-name">{name}</div>
          <div className={`integration-status${connected ? ' connected' : ''}`}>
            {connected ? 'Connected' : 'Not connected'}
          </div>
        </div>
        {connected && onDisconnect && (
          <button type="button" className="integration-disconnect-btn" disabled={busy} onClick={onDisconnect}>
            {busy ? '…' : 'Disconnect'}
          </button>
        )}
        {!connected && onConnect && (
          <button type="button" className="integration-connect-btn" disabled={busy} onClick={onConnect}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        )}
      </div>
      {error && <p className="integration-error">{error}</p>}
    </>
  );
}

/** What a signed-out user sees for an integration: the card, not connected, and the way to Account. */
export function SignInToConnect(props: Pick<ConnectCardProps, 'name' | 'icon' | 'iconClass' | 'iconBackground'>) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <ConnectCard {...props} connected={false} />
      <div className="auth-required-notice">
        <p>
          Sign in to your WindoM account to connect {props.name}.{' '}
          <button
            type="button"
            className="auth-required-link"
            onClick={() => document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_ACCOUNT))}
          >
            Go to Account
          </button>
        </p>
      </div>
    </div>
  );
}
