import { useSpotify, type SpotifyProblem } from '../../hooks/useSpotify';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { SPOTIFY_FAILURES } from '../../lib/spotify-api';
import { SETTINGS_EVENT, SPOTIFY_EVENT } from '../../lib/settings-events';
import { SpotifyLogo } from './SpotifyLogo';
import { SizeModeBox } from '../layout/SizeModeBox';

export function SpotifyPlayer() {
  const glassRef = useLiquidGlass<HTMLDivElement>('dock');
  const {
    isPlaying,
    progressMs,
    track,
    spotifyConnected,
    player,
    problem,
    busy,
    control,
    openSpotify,
    refreshIfStale,
  } = useSpotify();

  // Without a sign-in the dock is the way into the music library.
  if (!spotifyConnected) {
    return (
      <div
        ref={glassRef}
        className="spotify-dock spotify-dock--signed-out glass-dock"
        role="group"
        aria-label="Spotify player"
      >
        <button
          type="button"
          className="spotify-dock-logo spotify-dock-connect"
          onClick={() => document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_SPOTIFY))}
          aria-label="Connect Spotify"
          title="Connect Spotify"
        >
          <SpotifyLogo />
        </button>
        <LibraryButton labelled />
      </div>
    );
  }

  const pct = track && track.durationMs > 0 ? Math.min(100, (progressMs / track.durationMs) * 100) : 0;
  let nowPlaying = isPlaying ? 'Playing' : 'Nothing playing';
  if (track) nowPlaying = [track.name, track.artist].filter(Boolean).join(' · ');
  const toggleLabel = isPlaying ? 'Pause' : 'Play';
  // Something the user's click led to stays visible after the pointer leaves.
  const pinned = problem !== null && (problem.kind === 'starting' || problem.source === 'command');

  return (
    <SizeModeBox pin={pinned ? 'hover' : undefined}>
      <div
        ref={glassRef}
        className="spotify-dock glass-dock"
        role="group"
        aria-label="Spotify player"
        onMouseEnter={refreshIfStale}
        onFocus={refreshIfStale}
      >
        <a
          className="spotify-dock-logo"
          href={track?.url || 'https://open.spotify.com'}
          target="_blank"
          rel="noreferrer"
          aria-label="Open Spotify"
          title="Open Spotify"
        >
          <SpotifyLogo />
        </a>
        {/* Always visible. aria-disabled, so focus stays put. */}
        <button
          type="button"
          className="spotify-dock-ctrl spotify-dock-toggle"
          onClick={() => void control(isPlaying ? 'pause' : 'play')}
          title={`${toggleLabel} · ${nowPlaying}`}
          aria-label={toggleLabel}
          aria-busy={busy}
          aria-disabled={busy}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>

        {/* Expandable panel - hidden until hover or focus */}
        <div className="spotify-dock-expand">
          <div className="spotify-dock-expand-inner">
            <button
              type="button"
              className="spotify-dock-ctrl"
              onClick={() => void control('previous')}
              title="Previous"
              aria-label="Previous track"
              aria-disabled={busy}
            >
              <PrevIcon />
            </button>
            <button
              type="button"
              className="spotify-dock-ctrl"
              onClick={() => void control('next')}
              title="Next"
              aria-label="Next track"
              aria-disabled={busy}
            >
              <NextIcon />
            </button>
            <LibraryButton />
            {player && (
              <button
                type="button"
                className="spotify-dock-ctrl"
                onClick={() => void control('play', { here: true })}
                title="Play in WindoM"
                aria-label="Play in WindoM"
                aria-disabled={busy}
              >
                <HereIcon />
              </button>
            )}
            {/* Cover art stays as Spotify supplies it: square, still and uncovered. */}
            {track?.albumArt && <img src={track.albumArt} alt="" className="spotify-dock-art" />}
            <div className="spotify-dock-info">
              <div role="status">
                {problem ? (
                  <ProblemLine
                    problem={problem}
                    player={player}
                    onOpenSpotify={openSpotify}
                    onPlayHere={() => void control('play', { here: true })}
                  />
                ) : track?.url ? (
                  <a
                    className="spotify-dock-track-name"
                    href={track.url}
                    target="_blank"
                    rel="noreferrer"
                    title={nowPlaying}
                    dir="auto"
                  >
                    {nowPlaying}
                  </a>
                ) : (
                  <div className="spotify-dock-track-name" title={nowPlaying} dir="auto">
                    {nowPlaying}
                  </div>
                )}
              </div>
              <div className="spotify-dock-progress-bar">
                <div className="spotify-dock-progress-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </SizeModeBox>
  );
}

export function ProblemLine({
  problem,
  player,
  onOpenSpotify,
  onPlayHere,
}: {
  problem: SpotifyProblem;
  player: boolean;
  onOpenSpotify: () => void;
  onPlayHere: () => void;
}) {
  if (problem.kind === 'starting') {
    return <div className="spotify-dock-track-name">{player ? 'Starting…' : 'Opening Spotify…'}</div>;
  }

  const { short, long } = SPOTIFY_FAILURES[problem.kind];
  let action: { label: string; run: () => void } | null = null;
  if (problem.kind === 'NO_DEVICE') {
    action = player ? { label: 'Play here', run: onPlayHere } : { label: 'Open Spotify', run: onOpenSpotify };
  } else if (problem.kind === 'RECONNECT_REQUIRED' || problem.kind === 'NOT_CONNECTED') {
    action = { label: 'Reconnect', run: () => document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_SPOTIFY)) };
  }

  if (action) {
    return (
      <button type="button" className="spotify-dock-action" onClick={action.run} title={long}>
        {action.label}
        <span className="sr-only">. {long}</span>
      </button>
    );
  }
  return (
    <div className="spotify-dock-error" title={long}>
      {short}
      <span className="sr-only">. {long}</span>
    </div>
  );
}

export function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="6,4 20,12 6,20" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

/** Opens the music library. `labelled`: with the word "Music" beside the note, where the dock has room to say it. */
export function LibraryButton({ labelled = false }: { labelled?: boolean }) {
  return (
    <button
      type="button"
      className={`spotify-dock-ctrl spotify-dock-library${labelled ? ' spotify-dock-library--labelled' : ''}`}
      onClick={() => document.dispatchEvent(new CustomEvent(SPOTIFY_EVENT.OPEN_LIBRARY))}
      title="Browse music"
      aria-label="Browse music"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
      {labelled && <span className="spotify-dock-library-text">Music</span>}
    </button>
  );
}

export function HereIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}

export function PrevIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="19,20 9,12 19,4" />
      <line x1="5" y1="4" x2="5" y2="20" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function NextIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="5,4 15,12 5,20" />
      <line x1="19" y1="4" x2="19" y2="20" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}
