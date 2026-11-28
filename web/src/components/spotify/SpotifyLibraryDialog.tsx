import { useEffect, useRef, useState } from 'react';
import { usePlayPlaylist, usePlaylistInfo } from '../../hooks/useSpotifyLibrary';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { MUSIC_CATEGORIES } from '../../lib/spotify-catalog';
import { SpotifyLogo } from './SpotifyLogo';

const PAGE = 24;

export function SpotifyLibraryDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [categoryId, setCategoryId] = useState(MUSIC_CATEGORIES[0].id);
  const [shown, setShown] = useState(PAGE);
  const { inWindom, starting, problem, play, showEmbed } = usePlayPlaylist(onClose);
  const category = MUSIC_CATEGORIES.find((c) => c.id === categoryId) ?? MUSIC_CATEGORIES[0];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function openPremiumSetup() {
    onClose();
    document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_SPOTIFY));
  }

  return (
    <dialog
      ref={dialogRef}
      className="music-library"
      aria-labelledby="music-library-title"
      onClose={onClose}
      // A press on the backdrop lands on the dialog itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="music-library-body">
        <header className="music-library-header">
          <SpotifyLogo size={24} />
          <h2 id="music-library-title">Music</h2>
          <button type="button" className="music-library-close" onClick={onClose} aria-label="Close music">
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
