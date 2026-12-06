import { useEffect, useId, useRef, useState } from 'react';
import { Lock, MonitorSpeaker, X } from 'lucide-react';
import { useSpotifyDevices } from '../../hooks/useSpotifyControls';
import { SPOTIFY_FAILURES, type SpotifyDeviceInfo } from '../../lib/spotify-api';

interface Props {
  /** Move playback to this device. */
  onTransfer: (device: SpotifyDeviceInfo) => void;
  disabled?: boolean;
  disabledReason?: string;
}

/**
 * The devices Spotify can play on. The list sits over the card (inside it,
 * because the card clips what overflows), is read afresh each time it opens,
 * and closes on Escape, on a press outside, or when a device is chosen.
 */
export function DevicesPopover({ onTransfer, disabled = false, disabledReason }: Props) {
  const [open, setOpen] = useState(false);
  const { devices, status } = useSpotifyDevices(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="np-devices"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`spotify-dock-ctrl np-ctrl${disabled ? ' np-locked' : ''}`}
        aria-label="Playback devices"
        title={disabled ? disabledReason : 'Playback devices'}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
      >
        <MonitorSpeaker aria-hidden="true" />
        {disabled && <Lock className="np-lock" aria-hidden="true" />}
      </button>
      {open && (
        <div id={panelId} className="np-devices-panel" role="group" aria-label="Playback devices">
          <div className="np-devices-head">
            <span className="np-devices-title" aria-hidden="true">
              Devices
            </span>
            <button type="button" className="np-devices-close" aria-label="Close devices" title="Close" onClick={close}>
              <X aria-hidden="true" />
            </button>
          </div>
          {status === 'loading' && <p className="np-devices-note">Looking for devices…</p>}
          {status === 'ready' && devices.length === 0 && (
            <p className="np-devices-note">{SPOTIFY_FAILURES.NO_DEVICE.long}</p>
          )}
          {status !== 'loading' && status !== 'ready' && (
            <p className="np-devices-note" role="alert">
              {SPOTIFY_FAILURES[status].short}
            </p>
          )}
          {devices.map((device) => (
            <button
              key={device.id}
              type="button"
              className="np-device"
              aria-current={device.isActive ? 'true' : undefined}
              aria-disabled={device.isRestricted}
              title={device.isRestricted ? 'Spotify does not allow playback control on this device' : undefined}
              onClick={() => {
                if (device.isRestricted) return;
                onTransfer(device);
                close();
              }}
            >
              <span className="np-device-name" dir="auto">
                {device.name}
              </span>
              <span className="np-device-state">
                {device.isActive ? 'Playing here' : device.isRestricted ? 'Unavailable' : device.type}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
