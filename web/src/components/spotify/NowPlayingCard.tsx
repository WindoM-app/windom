import { useSpotify } from '../../hooks/useSpotify';
import { useSpotifyAccess } from '../../hooks/useSpotifyAccess';
import { useSpotifyEmbedItem } from '../../hooks/useSpotifyEmbed';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { SpotifyLogo } from './SpotifyLogo';
import { formatTrackTime as formatTime } from '../../utils/time';
import { SpotifyEmbed } from './SpotifyEmbed';
import { HereIcon, LibraryButton, NextIcon, PauseIcon, PlayIcon, PrevIcon, ProblemLine } from './SpotifyPlayer';

/**
 * The grid's corner player. Signed in to Spotify, it is WindoM's own card
 * (cover, track, progress, controls) and works for music playing anywhere:
 * inside WindoM with Premium, or on another device. Without a sign-in, or
 * when a pasted link is all there is, it is Spotify's embedded player.
 */
export function SpotifyCorner() {
  const { source, player } = useSpotifyAccess();
  const { item } = useSpotifyEmbedItem();
  // A pasted link keeps its embed unless WindoM plays the music itself.
  if (source && (player || !item)) return <NowPlayingCard />;
  return <SpotifyEmbed />;
}

export function NowPlayingCard() {
  const glassRef = useLiquidGlass<HTMLDivElement>('panel');
  const { isPlaying, progressMs, track, player, problem, busy, control, openSpotify, refreshIfStale } = useSpotify();
  const duration = track?.durationMs ?? 0;
  const pct = duration > 0 ? Math.min(100, (progressMs / duration) * 100) : 0;
  const toggleLabel = isPlaying ? 'Pause' : 'Play';

  return (
    <div
      ref={glassRef}
      className={`np-card glass-panel${track ? '' : ' np-card--idle'}`}
      role="group"
      aria-label="Spotify player"
      onMouseEnter={refreshIfStale}
      onFocus={refreshIfStale}
    >
      {/* Cover art stays as Spotify supplies it: square, still and uncovered. */}
      {track?.albumArt ? (
        <img className="np-art" src={track.albumArt} alt={track.album ? `Cover of ${track.album}` : ''} />
      ) : (
        <span className="np-art np-art--empty" aria-hidden="true">
          <SpotifyLogo size={28} />
        </span>
      )}

      <div className="np-body">
        <div className="np-meta">
          <div className="np-text" role="status">
            {problem ? (
              <ProblemLine
                problem={problem}
                player={player}
                onOpenSpotify={openSpotify}
                onPlayHere={() => void control('play', { here: true })}
              />
            ) : track ? (
              <>
                <a className="np-title" href={track.url} target="_blank" rel="noreferrer" dir="auto" title={track.name}>
                  {track.name}
                </a>
                <span className="np-artist" dir="auto" title={track.artist}>
                  {track.artist}
                </span>
              </>
            ) : (
              <span className="np-title np-title--idle">Nothing playing</span>
            )}
          </div>
          <a
            className="np-logo"
            href={track?.url || 'https://open.spotify.com'}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in Spotify"
            title="Open in Spotify"
          >
            <SpotifyLogo />
          </a>
        </div>

        {track && (
          <div className="np-progress">
            <span className="np-time" aria-hidden="true">
              {formatTime(progressMs)}
            </span>
            <div className="np-bar" aria-hidden="true">
              <div className="np-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="np-time" aria-hidden="true">
              {formatTime(duration)}
            </span>
            <span className="sr-only">
              {formatTime(progressMs)} of {formatTime(duration)}
            </span>
          </div>
        )}

        <div className="np-controls">
          <LibraryButton />
          <button
            type="button"
            className="spotify-dock-ctrl np-ctrl"
            onClick={() => void control('previous')}
            aria-label="Previous track"
            title="Previous"
            aria-disabled={busy}
          >
            <PrevIcon />
          </button>
          <button
            type="button"
            className="spotify-dock-ctrl np-ctrl np-toggle"
            onClick={() => void control(isPlaying ? 'pause' : 'play')}
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-busy={busy}
            aria-disabled={busy}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            className="spotify-dock-ctrl np-ctrl"
            onClick={() => void control('next')}
            aria-label="Next track"
            title="Next"
            aria-disabled={busy}
          >
            <NextIcon />
          </button>
          {player ? (
            <button
              type="button"
              className="spotify-dock-ctrl np-ctrl np-here"
              onClick={() => void control('play', { here: true })}
              aria-label="Play in WindoM"
              title="Play in WindoM"
              aria-disabled={busy}
            >
              <HereIcon />
            </button>
          ) : (
            <span className="np-ctrl-spacer" aria-hidden="true" />
          )}
        </div>
      </div>
    </div>
  );
}
