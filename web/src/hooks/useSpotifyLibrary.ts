import { useCallback, useEffect, useRef, useState } from 'react';
import { SPOTIFY_EVENT } from '../lib/settings-events';
import { removeEmbedItem, saveEmbedItem } from '../lib/spotify-embed';
import { playInWindom } from '../lib/spotify-player';
import { lookUpPlaylist, type PlaylistLookup } from '../lib/spotify-playlist-info';
import { SPOTIFY_FAILURES } from '../lib/spotify-api';
import { deviceSpotify } from '../lib/spotify-source';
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
