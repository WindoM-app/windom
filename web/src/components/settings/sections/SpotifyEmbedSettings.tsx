import { useSpotifyEmbedItem, useSpotifyEmbedTheme } from '../../../hooks/useSpotifyEmbed';
import { EMBED_THEMES } from '../../../lib/spotify-embed';
import { Segmented } from '../../ui/Segmented';
import { SETTINGS_EVENT, SPOTIFY_EVENT } from '../../../lib/settings-events';

/** Music that works for everyone: the built-in library, in Spotify's own player. */
/** Close Settings and open the music library, where a pick replaces this one. */
function browse() {
  document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.CLOSE));
  document.dispatchEvent(new CustomEvent(SPOTIFY_EVENT.OPEN_LIBRARY));
}

export function SpotifyEmbedSettings() {
  const { item, remove } = useSpotifyEmbedItem();
  const { theme, choose } = useSpotifyEmbedTheme();

  return (
    <div className="settings-group">
      <span className="settings-label">Music</span>
      <p className="settings-hint" style={{ marginBottom: '8px', lineHeight: '1.6' }}>
        Ready-made playlists, no account or setup. Without Premium, Spotify decides what plays and may offer only
        previews if you are not signed in to Spotify in this browser.
      </p>
      <button type="button" className="integration-connect-btn" onClick={browse} style={{ width: '100%' }}>
        Browse music
      </button>
      <Segmented
        label="Player colour"
        value={theme}
        options={EMBED_THEMES}
        onChange={choose}
        className="spotify-embed-theme"
      />
      {item && (
        <button type="button" className="auth-required-link spotify-embed-remove" onClick={() => void remove()}>
          Remove the corner player
        </button>
      )}
    </div>
  );
}
