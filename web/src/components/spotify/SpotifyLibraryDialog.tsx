import { useCallback, useEffect, useRef, useState } from 'react';
import { remeasureGlass, useLiquidGlass } from '../../hooks/useLiquidGlass';
import { usePlayPlaylist, usePlaylistInfo } from '../../hooks/useSpotifyLibrary';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { MUSIC_CATEGORIES } from '../../lib/spotify-catalog';
import { SpotifyLogo } from './SpotifyLogo';

const PAGE = 24;

/**
 * How long to wait for the exit transition before closing anyway: the exit's
 * duration (a plain fade under reduced motion) plus a margin. transitionend
 * never fires when nothing transitions - jsdom, a hidden tab, a browser
 * without discrete transitions - so the timer is the guarantee, the event
 * only the shortcut.
 */
function exitTimeout(dialog: HTMLDialogElement): number {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = parseFloat(getComputedStyle(dialog).getPropertyValue(reduced ? '--dur-fade' : '--dur-lg-out'));
  return (Number.isFinite(ms) ? ms : reduced ? 150 : 240) + 100;
}

export function SpotifyLibraryDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [categoryId, setCategoryId] = useState(MUSIC_CATEGORIES[0].id);
  const [shown, setShown] = useState(PAGE);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const doneRef = useRef(false);
  const exitRef = useRef<() => void>(undefined);
  const category = MUSIC_CATEGORIES.find((c) => c.id === categoryId) ?? MUSIC_CATEGORIES[0];

  // Opened before the glass registers, so the pane is measured in the top
  // layer rather than as a display: none dialog.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  useLiquidGlass<HTMLDialogElement>('panel', dialogRef);
  useEffect(() => () => exitRef.current?.(), []);

  // The end of the exit: close() hands focus back to whatever opened the
  // library, then the parent unmounts it.
  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    onClose();
  }, [onClose]);

  // Every way out - the × button, Escape, the backdrop, a playlist starting -
  // comes through here, so each one plays the same exit.
  const requestClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (closingRef.current) return;
    closingRef.current = true;
    if (!dialog?.open) return finish();
    setClosing(true);
    const end = () => {
      dialog.removeEventListener('transitionend', onEnd);
      window.clearTimeout(timer);
      exitRef.current = undefined;
    };
    const onEnd = (e: Event) => {
      // Only the pane's own fade: children, ::backdrop and the glass rim's
      // ::before fire transitionend here too.
      if (
        e.target !== dialog ||
        (e as TransitionEvent).pseudoElement ||
        (e as TransitionEvent).propertyName !== 'opacity'
      )
        return;
      end();
      finish();
    };
    const timer = window.setTimeout(() => {
      end();
      finish();
    }, exitTimeout(dialog));
    dialog.addEventListener('transitionend', onEnd);
    exitRef.current = end;
  }, [finish]);

  const { inWindom, starting, problem, play, showEmbed } = usePlayPlaylist(requestClose);

  function openPremiumSetup() {
    requestClose();
    document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_SPOTIFY));
  }

  return (
    <dialog
      ref={dialogRef}
      className="music-library glass-panel"
      aria-labelledby="music-library-title"
      data-closing={closing || undefined}
      onCancel={(e) => {
        // Escape: the same animated exit instead of the browser's instant one.
        e.preventDefault();
        requestClose();
      }}
      // Closed by the browser itself (a second Escape it will not let us
      // cancel): nothing left to animate.
      onClose={finish}
      onTransitionEnd={(e) => {
        // The open has settled: re-align the rim with where the pane ended up.
        if (e.target === e.currentTarget && !closing && e.propertyName === 'translate') remeasureGlass();
      }}
      // A press on the backdrop lands on the dialog itself.
      onClick={(e) => e.target === e.currentTarget && requestClose()}
    >
      <div className="music-library-body">
        <header className="music-library-header">
          <SpotifyLogo size={24} />
          <h2 id="music-library-title">Music</h2>
          <button type="button" className="music-library-close" onClick={requestClose} aria-label="Close music">
            ×
          </button>
        </header>
        <p className="music-library-hint">
          {inWindom ? (
            'Pick a playlist and it plays inside WindoM.'
          ) : (
            <>
              Pick a playlist, then press play in Spotify&apos;s player in the bottom corner.{' '}
              <button type="button" className="auth-required-link" onClick={openPremiumSetup}>
                Have Premium? Play inside WindoM
              </button>
            </>
          )}
        </p>
        <div className="music-library-columns">
          <nav className="music-library-categories" aria-label="Kinds of music">
            {MUSIC_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === category.id}
                onClick={() => {
                  setCategoryId(c.id);
                  setShown(PAGE);
                }}
              >
                {c.label}
              </button>
            ))}
          </nav>
          <div className="music-library-results" key={category.id}>
            <ul className="music-library-grid" aria-label={`${category.label} playlists`}>
              {category.playlists.slice(0, shown).map((id) => (
                <PlaylistCard
                  key={id}
                  id={id}
                  starting={starting === id}
                  problem={problem?.id === id ? problem.message : null}
                  onPlay={() => void play(id)}
                  onEmbed={() => void showEmbed(id)}
                />
              ))}
            </ul>
            {shown < category.playlists.length && (
              <button type="button" className="music-library-more" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({category.playlists.length - shown} left)
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}

interface CardProps {
  id: string;
  starting: boolean;
  problem: string | null;
  onPlay: () => void;
  onEmbed: () => void;
}

function PlaylistCard({ id, starting, problem, onPlay, onEmbed }: CardProps) {
  const { ref, info } = usePlaylistInfo(id);
  if (info === 'gone') return null;
  const found = typeof info === 'object' ? info : null;
  const title = found?.title ?? (info === 'offline' ? 'Playlist (offline)' : 'Loading…');

  return (
    <li ref={ref}>
      <button type="button" className="music-card" onClick={onPlay} aria-busy={starting}>
        {/* Cover art as Spotify supplies it: square, still and uncovered. */}
        {found?.cover ? (
          <img src={found.cover} alt="" width={300} height={300} />
        ) : (
          <span className="music-card-blank" aria-hidden="true" />
        )}
        <span className="music-card-title" dir="auto">
          {title}
        </span>
        {starting && <span className="music-card-note">Starting…</span>}
      </button>
      {problem && (
        <div className="music-card-problem" role="alert">
          {problem}{' '}
          <button type="button" className="auth-required-link" onClick={onEmbed}>
            Use Spotify&apos;s player
          </button>
        </div>
      )}
    </li>
  );
}
