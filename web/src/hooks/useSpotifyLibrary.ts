import { useCallback, useEffect, useRef, useState } from 'react';
import { SPOTIFY_EVENT } from '../lib/settings-events';
import { removeEmbedItem, saveEmbedItem } from '../lib/spotify-embed';
import { playInWindom } from '../lib/spotify-player';
import { lookUpPlaylist, type PlaylistLookup } from '../lib/spotify-playlist-info';
import {
  SPOTIFY_FAILURES,
  type LibraryItem,
  type LibraryShelf,
  type LikedSummary,
  type SpotifyFailure,
} from '../lib/spotify-api';
import { deviceSpotify, spotifyFor } from '../lib/spotify-source';
import { useSpotifyAccess } from './useSpotifyAccess';

/** Whether the library has been asked for. */
export function useSpotifyLibraryOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    document.addEventListener(SPOTIFY_EVENT.OPEN_LIBRARY, show);
    return () => document.removeEventListener(SPOTIFY_EVENT.OPEN_LIBRARY, show);
  }, []);
  return { open, close: useCallback(() => setOpen(false), []) };
}

/**
 * Playing a library playlist: inside WindoM when that is turned on, otherwise in
 * Spotify's embedded player, which needs no sign-in.
 */
export function usePlayPlaylist(onStarted: () => void) {
  const { source, player } = useSpotifyAccess();
  const inWindom = source === 'device' && player;
  const [starting, setStarting] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const busyRef = useRef(false);

  const showEmbed = useCallback(
    async (id: string) => {
      await saveEmbedItem({ type: 'playlist', id });
      onStarted();
    },
    [onStarted],
  );

  const play = useCallback(
    async (id: string) => {
      if (busyRef.current) return;
      setProblem(null);
      if (!inWindom) return showEmbed(id);
      busyRef.current = true;
      setStarting(id);
      const result = await playInWindom(deviceSpotify, `spotify:playlist:${id}`);
      busyRef.current = false;
      setStarting(null);
      if (!result.ok) return setProblem({ id, message: SPOTIFY_FAILURES[result.failure].long });
      // Two players must not be left on the page.
      await removeEmbedItem();
      document.dispatchEvent(new CustomEvent(SPOTIFY_EVENT.CHANGED));
      onStarted();
    },
    [inWindom, showEmbed, onStarted],
  );

  return { inWindom, starting, problem, play, showEmbed };
}

/** Name and cover for one card, asked for once it comes near the screen. */
export function usePlaylistInfo(id: string) {
  const ref = useRef<HTMLLIElement>(null);
  const [info, setInfo] = useState<PlaylistLookup | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => void lookUpPlaylist(id).then((result) => live && setInfo(result));
    const node = ref.current;
    if (typeof IntersectionObserver === 'undefined' || !node) {
      load();
      return () => {
        live = false;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        load();
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [id]);

  return { ref, info };
}

export type MyShelf = 'liked' | LibraryShelf;

interface ShelfState {
  items: LibraryItem[];
  next: number | null;
  total: number;
  loading: boolean;
  failure: SpotifyFailure | null;
}

const EMPTY_SHELF: ShelfState = { items: [], next: 0, total: 0, loading: false, failure: null };

/**
 * The signed-in user's own music: Liked Songs, their playlists, their saved
 * albums. Read through whichever connection exists (this browser's sign-in or
 * the WindoM account), a page at a time, only while `active`.
 */
export function useMyMusic(active: boolean) {
  const { source } = useSpotifyAccess();
  const [liked, setLiked] = useState<{ data: LikedSummary | null; failure: SpotifyFailure | null; loading: boolean }>({
    data: null,
    failure: null,
    loading: false,
  });
  const [shelves, setShelves] = useState<Record<LibraryShelf, ShelfState>>({
    playlists: EMPTY_SHELF,
    albums: EMPTY_SHELF,
  });
  const loadingRef = useRef<Record<LibraryShelf, boolean>>({ playlists: false, albums: false });

  const loadMore = useCallback(
    async (shelf: LibraryShelf) => {
      if (!source || loadingRef.current[shelf]) return;
      const offset = shelves[shelf].next;
      if (offset === null) return;
      loadingRef.current[shelf] = true;
      setShelves((s) => ({ ...s, [shelf]: { ...s[shelf], loading: true, failure: null } }));
      const result = await spotifyFor(source).fetchMyShelf(shelf, offset);
      loadingRef.current[shelf] = false;
      setShelves((s) => {
        const was = s[shelf];
        if (!result.ok) return { ...s, [shelf]: { ...was, loading: false, failure: result.failure } };
        const { items, next, total } = result.data;
        return { ...s, [shelf]: { items: [...was.items, ...items], next, total, loading: false, failure: null } };
      });
    },
    [source, shelves],
  );

  // The first page of each, once, when the view opens.
  const started = useRef(false);
  useEffect(() => {
    if (!active || !source || started.current) return;
    started.current = true;
    setLiked((l) => ({ ...l, loading: true }));
    void spotifyFor(source)
      .fetchLiked()
      .then((r) => setLiked({ data: r.ok ? r.data : null, failure: r.ok ? null : r.failure, loading: false }));
    void loadMore('playlists');
    void loadMore('albums');
  }, [active, source, loadMore]);

  // Every shelf failing the same way for want of scopes is one message, not three.
  const scopeMissing =
    liked.failure === 'SCOPE_MISSING' ||
    shelves.playlists.failure === 'SCOPE_MISSING' ||
    shelves.albums.failure === 'SCOPE_MISSING';

  return { signedIn: source !== null, liked, shelves, loadMore, scopeMissing };
}

/**
 * Playing something of the user's own: inside WindoM when that is on, else on
 * the Spotify device in use (Premium). Private playlists and Liked Songs have
 * no embed, so there is no third way.
 */
export function usePlayMine(onStarted: () => void) {
  const { source, player } = useSpotifyAccess();
  const inWindom = source === 'device' && player;
  const [starting, setStarting] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ uri: string; message: string } | null>(null);
  const busyRef = useRef(false);

  const play = useCallback(
    async (uri: string) => {
      if (busyRef.current || !source) return;
      busyRef.current = true;
      setProblem(null);
      setStarting(uri);
      const result = inWindom ? await playInWindom(deviceSpotify, uri) : await spotifyFor(source).playContext(uri);
      busyRef.current = false;
      setStarting(null);
      if (!result.ok) return setProblem({ uri, message: SPOTIFY_FAILURES[result.failure].long });
      if (inWindom) await removeEmbedItem();
      document.dispatchEvent(new CustomEvent(SPOTIFY_EVENT.CHANGED));
      onStarted();
    },
    [source, inWindom, onStarted],
  );

  return { inWindom, starting, problem, play };
}
