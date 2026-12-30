import { useState } from 'react';
import { useMyMusic, usePlayMine, usePlayPlaylist, usePlaylistInfo, type MyShelf } from '../../hooks/useSpotifyLibrary';
import { SPOTIFY_FAILURES, type LibraryItem } from '../../lib/spotify-api';
import { SETTINGS_EVENT } from '../../lib/settings-events';
import { MUSIC_CATEGORIES } from '../../lib/spotify-catalog';
import { LibraryWindow, useLibraryWindow } from '../ui/LibraryWindow';
import { SpotifyLogo } from './SpotifyLogo';

const PAGE = 24;

const MY_SHELVES: Array<{ id: MyShelf; label: string }> = [
  { id: 'liked', label: 'Liked Songs' },
  { id: 'playlists', label: 'Your playlists' },
  { id: 'albums', label: 'Saved albums' },
];

/** The hint above your own library: where a pick will play. */
function mineHint(inWindom: boolean): string {
  if (inWindom) return 'Pick something of yours and it plays inside WindoM.';
  return 'Pick something of yours and it plays on the Spotify device you are using (needs Premium).';
}

export function SpotifyLibraryDialog({ onClose }: { onClose: () => void }) {
  const win = useLibraryWindow(onClose);
  const { requestClose } = win;
  const [categoryId, setCategoryId] = useState(MUSIC_CATEGORIES[0].id);
  const [view, setView] = useState<'browse' | 'mine'>('browse');
  const [shelf, setShelf] = useState<MyShelf>('liked');
  const [shown, setShown] = useState(PAGE);
  const category = MUSIC_CATEGORIES.find((c) => c.id === categoryId) ?? MUSIC_CATEGORIES[0];

  const { inWindom, starting, problem, play, showEmbed } = usePlayPlaylist(requestClose);
  const mine = useMyMusic(view === 'mine');
  const playMine = usePlayMine(requestClose);
  const showingMine = view === 'mine' && mine.signedIn;

  function openPremiumSetup() {
    requestClose();
    document.dispatchEvent(new CustomEvent(SETTINGS_EVENT.OPEN_SPOTIFY));
  }

  return (
    <LibraryWindow
      win={win}
      className="music-library"
      title="Music"
      closeLabel="Close music"
      icon={<SpotifyLogo size={24} />}
    >
      <p className="library-window-hint">
        {showingMine && mineHint(playMine.inWindom)}
        {!showingMine && inWindom && 'Pick a playlist and it plays inside WindoM.'}
        {!showingMine && !inWindom && (
          <>
            Pick a playlist, then press play in Spotify&apos;s player in the bottom corner.{' '}
            <button type="button" className="auth-required-link" onClick={openPremiumSetup}>
              Have Premium? Play inside WindoM
            </button>
          </>
        )}
      </p>
      <div className="library-window-columns">
        <div className="library-window-side">
          {mine.signedIn && (
            <div className="music-library-switch" role="group" aria-label="Library">
              <button type="button" aria-pressed={view === 'browse'} onClick={() => setView('browse')}>
                Browse
              </button>
              <button type="button" aria-pressed={view === 'mine'} onClick={() => setView('mine')}>
                Your music
              </button>
            </div>
          )}
          {showingMine ? (
            <nav className="library-window-nav" aria-label="Your music">
              {MY_SHELVES.map((s) => (
                <button key={s.id} type="button" aria-pressed={s.id === shelf} onClick={() => setShelf(s.id)}>
                  {s.label}
                </button>
              ))}
            </nav>
          ) : (
            <nav className="library-window-nav" aria-label="Kinds of music">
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
          )}
        </div>
        {showingMine ? (
          <div className="library-window-results" key={`mine-${shelf}`}>
            {mine.scopeMissing ? (
              <div className="library-window-empty" role="status">
                <p>{SPOTIFY_FAILURES.SCOPE_MISSING.long}</p>
                <button type="button" className="library-window-more" onClick={openPremiumSetup}>
                  Reconnect Spotify
                </button>
              </div>
            ) : shelf === 'liked' ? (
              <LikedShelf
                liked={mine.liked}
                starting={playMine.starting}
                problem={playMine.problem}
                onPlay={(uri) => void playMine.play(uri)}
              />
            ) : (
              <MyShelfGrid
                label={shelf === 'playlists' ? 'Your playlists' : 'Your saved albums'}
                empty={shelf === 'playlists' ? 'No playlists yet.' : 'No saved albums yet.'}
                state={mine.shelves[shelf]}
                starting={playMine.starting}
                problem={playMine.problem}
                onPlay={(uri) => void playMine.play(uri)}
                onMore={() => void mine.loadMore(shelf)}
              />
            )}
          </div>
        ) : (
          <div className="library-window-results" key={category.id}>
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
              <button type="button" className="library-window-more" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({category.playlists.length - shown} left)
              </button>
            )}
          </div>
        )}
      </div>
    </LibraryWindow>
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

type MyMusic = ReturnType<typeof useMyMusic>;
type Problem = { uri: string; message: string } | null;

function LikedShelf({
  liked,
  starting,
  problem,
  onPlay,
}: {
  liked: MyMusic['liked'];
  starting: string | null;
  problem: Problem;
  onPlay: (uri: string) => void;
}) {
  if (liked.failure) return <ShelfMessage text={SPOTIFY_FAILURES[liked.failure].long} />;
  if (!liked.data) return <ShelfMessage text="Loading…" busy />;
  const { uri, total, image } = liked.data;
  return (
    <ul className="music-library-grid" aria-label="Liked Songs">
      <MineCard
        item={{ id: 'liked', uri, name: 'Liked Songs', image, by: '', tracks: total }}
        liked
        starting={starting === uri}
        problem={problem?.uri === uri ? problem.message : null}
        onPlay={() => onPlay(uri)}
      />
    </ul>
  );
}

function MyShelfGrid({
  label,
  empty,
  state,
  starting,
  problem,
  onPlay,
  onMore,
}: {
  label: string;
  empty: string;
  state: MyMusic['shelves']['playlists'];
  starting: string | null;
  problem: Problem;
  onPlay: (uri: string) => void;
  onMore: () => void;
}) {
  if (!state.items.length) {
    if (state.failure) return <ShelfMessage text={SPOTIFY_FAILURES[state.failure].long} />;
    if (state.loading || state.next === 0) return <ShelfMessage text="Loading…" busy />;
    return <ShelfMessage text={empty} />;
  }
  return (
    <>
      <ul className="music-library-grid" aria-label={label}>
        {state.items.map((item) => (
          <MineCard
            key={item.uri}
            item={item}
            starting={starting === item.uri}
            problem={problem?.uri === item.uri ? problem.message : null}
            onPlay={() => onPlay(item.uri)}
          />
        ))}
      </ul>
      {state.next !== null && (
        <button type="button" className="library-window-more" onClick={onMore} aria-busy={state.loading}>
          {state.loading ? 'Loading…' : `Show more (${state.total - state.items.length} left)`}
        </button>
      )}
    </>
  );
}

function ShelfMessage({ text, busy }: { text: string; busy?: boolean }) {
  return (
    <p className="library-window-empty" role="status" aria-busy={busy}>
      {text}
    </p>
  );
}

function MineCard({
  item,
  liked,
  starting,
  problem,
  onPlay,
}: {
  item: LibraryItem;
  liked?: boolean;
  starting: boolean;
  problem: string | null;
  onPlay: () => void;
}) {
  const count = item.tracks === null ? '' : `${item.tracks} ${item.tracks === 1 ? 'song' : 'songs'}`;
  const sub = [item.by, count].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" className="music-card" onClick={onPlay} aria-busy={starting}>
        {/* Cover art as Spotify supplies it: square, still and uncovered. */}
        {item.image && !liked ? (
          <img src={item.image} alt="" width={300} height={300} />
        ) : (
          <span className={`music-card-blank${liked ? ' music-card-liked' : ''}`} aria-hidden="true">
            {liked ? '♥' : null}
          </span>
        )}
        <span className="music-card-title" dir="auto">
          {item.name}
        </span>
        {sub && (
          <span className="music-card-sub" dir="auto">
            {sub}
          </span>
        )}
        {starting && <span className="music-card-note">Starting…</span>}
      </button>
      {problem && (
        <div className="music-card-problem" role="alert">
          {problem}
        </div>
      )}
    </li>
  );
}
