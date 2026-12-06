import { useEffect, useState } from 'react';
import { Heart, ListPlus, Lock, Repeat, Repeat1, Shuffle, Volume2, VolumeX } from 'lucide-react';
import { useSpotify } from '../../hooks/useSpotify';
import { useSpotifyLike, useSpotifyProduct } from '../../hooks/useSpotifyControls';
import { SPOTIFY_FAILURES, type RepeatMode } from '../../lib/spotify-api';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { Slider } from '../ui/Slider';
import { DevicesPopover } from './DevicesPopover';
import { useSpotifyAccess } from '../../hooks/useSpotifyAccess';
import { useSpotifyEmbedItem } from '../../hooks/useSpotifyEmbed';
import { useLiquidGlass } from '../../hooks/useLiquidGlass';
import { SpotifyLogo } from './SpotifyLogo';
import { formatTrackTime as formatTime } from '../../utils/time';
import { SpotifyEmbed } from './SpotifyEmbed';
import { SizeModeBox } from '../layout/SizeModeBox';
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
  if (source && (player || !item)) {
    return (
      <SizeModeBox>
        <NowPlayingCard />
      </SizeModeBox>
    );
  }
  // Spotify's frame cannot work small, and it is not WindoM's to grow: it fills its tile and the
  // tile's size modes (`m`) never apply, or it would swell over the widgets around it.
  return (
    <SizeModeBox pin="rest">
      <SpotifyEmbed />
    </SizeModeBox>
  );
}

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: 'context', context: 'track', track: 'off' };
const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat off', context: 'Repeat all', track: 'Repeat track' };
const PREMIUM_HINT = 'Needs Spotify Premium';
const NOTICE_MS = 2500;

/** A button that stays focusable and says why when it cannot act. */
function ExtraButton({
  label,
  pressed,
  blocked,
  locked = false,
  onClick,
  children,
  tier = 'np-roomy',
}: {
  label: string;
  pressed?: boolean;
  blocked?: string;
  /** The block is a plan limit (Premium), not a state of the track: show a lock. */
  locked?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  tier?: string;
}) {
  return (
    <button
      type="button"
      className={`spotify-dock-ctrl np-ctrl ${tier}${pressed ? ' np-on' : ''}${locked ? ' np-locked' : ''}`}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={blocked !== undefined}
      title={blocked ?? label}
      onClick={() => {
        if (blocked === undefined) onClick();
      }}
    >
      {children}
      {locked && <Lock className="np-lock" aria-hidden="true" />}
    </button>
  );
}

export function NowPlayingCard() {
  const glassRef = useLiquidGlass<HTMLDivElement>('panel');
  const {
    isPlaying,
    progressMs,
    track,
    volume,
    shuffle,
    repeat,
    player,
    problem,
    busy,
    control,
    setVolume,
    seek,
    setShuffle,
    setRepeat,
    addToQueue,
    transfer,
    openSpotify,
    refreshIfStale,
  } = useSpotify();
  const product = useSpotifyProduct();
  const like = useSpotifyLike(track);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);
  // Free accounts: these controls stay, switched off, with the reason.
  const premium = product === 'free' ? PREMIUM_HINT : undefined;
  const duration = track?.durationMs ?? 0;
  const pct = duration > 0 ? Math.min(100, (progressMs / duration) * 100) : 0;
  const toggleLabel = isPlaying ? 'Pause' : 'Play';

  return (
    <div className="np-frame">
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
                  <a
                    className="np-title"
                    href={track.url}
                    target="_blank"
                    rel="noreferrer"
                    dir="auto"
                    title={track.name}
                  >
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
              {duration > 0 && (
                <div className="np-seek">
                  <Slider
                    label="Seek"
                    value={progressMs}
                    max={duration}
                    step={1000}
                    valueText={(v) => `${formatTime(v)} of ${formatTime(duration)}`}
                    disabled={premium !== undefined}
                    disabledReason={premium}
                    onCommit={(ms) => void seek(ms)}
                  />
                  {premium && <Lock className="np-lock np-lock--inline" aria-hidden="true" />}
                </div>
              )}
              <span className="np-time" aria-hidden="true">
                {formatTime(duration)}
              </span>
              <span className="sr-only np-progress-text">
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

          {track && (
            <div className="np-extras">
              {like.needsReconnect ? (
                <button
                  type="button"
                  className="spotify-dock-action np-reconnect np-roomy"
                  title={SPOTIFY_FAILURES.SCOPE_MISSING.long}
                  onClick={() => document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_SPOTIFY))}
                >
                  Reconnect to enable
                </button>
              ) : (
                <ExtraButton
                  label={like.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  pressed={like.liked === true}
                  blocked={track.id ? undefined : 'Local files cannot be liked'}
                  onClick={like.toggle}
                >
                  <Heart aria-hidden="true" fill={like.liked ? 'currentColor' : 'none'} />
                </ExtraButton>
              )}
              <ExtraButton
                label="Shuffle"
                pressed={shuffle}
                blocked={premium}
                locked={premium !== undefined}
                onClick={() => void setShuffle(!shuffle)}
              >
                <Shuffle aria-hidden="true" />
              </ExtraButton>
              <ExtraButton
                label={REPEAT_LABEL[repeat]}
                pressed={repeat !== 'off'}
                blocked={premium}
                locked={premium !== undefined}
                onClick={() => void setRepeat(NEXT_REPEAT[repeat])}
              >
                {repeat === 'track' ? <Repeat1 aria-hidden="true" /> : <Repeat aria-hidden="true" />}
              </ExtraButton>
              {volume !== null && (
                <span className="np-volume np-roomy">
                  {volume === 0 ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
                  <Slider
                    label="Volume"
                    value={volume}
                    max={100}
                    valueText={(v) => `${v}%`}
                    disabled={premium !== undefined}
                    disabledReason={premium}
                    onCommit={(v) => void setVolume(v)}
                  />
                  {premium && <Lock className="np-lock np-lock--inline" aria-hidden="true" />}
                </span>
              )}
              <ExtraButton
                tier="np-full"
                label="Add to queue"
                blocked={premium ?? (track.id ? undefined : 'Local files cannot be queued')}
                locked={premium !== undefined}
                onClick={() => void addToQueue().then((ok) => ok && setNotice('Added to queue'))}
              >
                <ListPlus aria-hidden="true" />
              </ExtraButton>
              <span className="np-full">
                <DevicesPopover
                  onTransfer={(d) => void transfer(d)}
                  disabled={premium !== undefined}
                  disabledReason={premium}
                />
              </span>
            </div>
          )}
          <div className="np-note" role="status">
            {notice ?? (like.failure ? SPOTIFY_FAILURES[like.failure].short : null)}
            {!notice && !like.failure && premium && (
              <span className="np-hint np-roomy">
                <Lock aria-hidden="true" />
                {premium} for volume, seek and devices
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
