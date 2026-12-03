import { Music, X } from 'lucide-react';
import { SPOTIFY_EVENT } from '../../lib/settings-events';

interface Props {
  onDismiss: () => Promise<void>;
}

export function SpotifyNotice({ onDismiss }: Props): React.ReactElement {
  function browse(): void {
    document.dispatchEvent(new CustomEvent(SPOTIFY_EVENT.OPEN_LIBRARY));
    void onDismiss();
  }

  return (
    <div className="spotify-notice" role="status">
      <div className="spotify-notice-icon">
        <Music size={18} />
      </div>
      <div className="spotify-notice-content">
        <span className="spotify-notice-title">Music is here</span>
        <span className="spotify-notice-sub">Ready-made Spotify playlists, no account needed.</span>
      </div>
      <button type="button" className="spotify-notice-connect" onClick={browse}>
        Browse
      </button>
      <button type="button" className="spotify-notice-dismiss" onClick={() => void onDismiss()} aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  );
}
