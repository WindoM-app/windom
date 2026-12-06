import {
  createContext,
  createElement,
  useState,
  useEffect,
  useRef,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import {
  SPOTIFY_TICKER_INTERVAL_MS,
  SPOTIFY_POLL_INTERVAL_MS,
  SPOTIFY_CONFIRM_DELAYS_MS,
  SPOTIFY_DEVICE_RETRY_MS,
  SPOTIFY_DEVICE_ATTEMPTS,
  SPOTIFY_STALE_MS,
  SPOTIFY_RATE_LIMIT_BACKOFF_MS,
  SPOTIFY_COMMAND_ERROR_MS,
} from '../lib/timing-constants';
import { startVisibleInterval } from '../lib/visible-interval';
import { SPOTIFY_EVENT } from '../lib/settings-events';
import { playHere, playOrPlayHere } from '../lib/spotify-player';
import { deviceSpotify, spotifyFor } from '../lib/spotify-source';
import { useSpotifyAccess } from './useSpotifyAccess';
import {
  openSpotifyWebPlayer,
  type NowPlaying,
  type PlaybackAction,
  type SpotifyFailure,
  type SpotifyResult,
  type SpotifyTrack,
} from '../lib/spotify-api';

export type SpotifyProblem =
  | { kind: 'starting' }
  | { kind: SpotifyFailure; source: 'poll' }
  | { kind: SpotifyFailure; source: 'command'; at: number };

const NOTHING: NowPlaying = {
  isPlaying: false,
  progressMs: 0,
  track: null,
  volume: null,
  shuffle: false,
  repeat: 'off',
  deviceName: null,
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Whether what Spotify reports already shows the effect of `action`. */
function reflects(action: PlaybackAction, before: NowPlaying, now: NowPlaying): boolean {
  if (action === 'play') return now.isPlaying;
  if (action === 'pause') return !now.isPlaying;
  const changed = now.track?.url !== before.track?.url || now.track?.name !== before.track?.name;
  // "Previous" restarts the same track when it is more than a few seconds in.
  return changed || (action === 'previous' && now.progressMs < before.progressMs);
}

/** A poll that worked settles earlier problems, but not ones the user still has to act on. */
function problemAfterPoll(problem: SpotifyProblem | null, data: NowPlaying): SpotifyProblem | null {
  if (!problem || problem.kind === 'starting') return problem;
  if (problem.source === 'poll') return null;
  if (problem.kind === 'NO_DEVICE') return data.isPlaying ? null : problem;
  return Date.now() - problem.at < SPOTIFY_COMMAND_ERROR_MS ? problem : null;
}

/** The playback state and commands. `active`: poll Spotify (someone is showing it). */
function useSpotifyState(active: boolean) {
  const { source, player } = useSpotifyAccess();
  const spotifyConnected = source !== null;
  const api = spotifyFor(source ?? 'server');
  const [state, setState] = useState<NowPlaying>(NOTHING);
  const [problem, setProblem] = useState<SpotifyProblem | null>(null);
  const [busy, setBusy] = useState(false);

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  /** Bumped by every command and on teardown: answers to older questions are dropped. */
  const epochRef = useRef(0);
  const busyRef = useRef(false);
  /** True from a command until Spotify reflects it, so a poll cannot undo the click. */
  const settlingRef = useRef(false);
  const polledAtRef = useRef(0);
  const pollingRef = useRef(false);
  const blockedUntilRef = useRef(0);
  /** The reported position and when it was read; the progress bar counts from here. */
  const anchorRef = useRef({ progressMs: 0, at: 0 });

  const apply = useCallback((data: NowPlaying) => {
    anchorRef.current = { progressMs: data.progressMs, at: Date.now() };
    stateRef.current = data;
    setState(data);
  }, []);

  const refresh = useCallback(async () => {
    if (pollingRef.current || settlingRef.current || Date.now() < blockedUntilRef.current) return;
    pollingRef.current = true;
    const epoch = epochRef.current;
    const result = await api.fetchNowPlaying();
    pollingRef.current = false;
    if (epoch !== epochRef.current) return;
    polledAtRef.current = Date.now();

    if (result.ok) {
      apply(result.data);
      setProblem((p) => problemAfterPoll(p, result.data));
      return;
    }
    if (result.failure === 'RATE_LIMITED') blockedUntilRef.current = Date.now() + SPOTIFY_RATE_LIMIT_BACKOFF_MS;
    // Keep the last track on screen, but stop claiming it is advancing.
    setState((prev) => ({ ...prev, isPlaying: false }));
    setProblem({ kind: result.failure, source: 'poll' });
  }, [api, apply]);

  /** For when the user is about to look at, or click, the player. */
  const refreshIfStale = useCallback(() => {
    if (Date.now() - polledAtRef.current > SPOTIFY_STALE_MS) void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!spotifyConnected || !active) return;
    void refresh();
    const stopPolling = startVisibleInterval(() => void refresh(), SPOTIFY_POLL_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (!document.hidden) refreshIfStale();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      epochRef.current += 1;
      busyRef.current = false;
      settlingRef.current = false;
      pollingRef.current = false;
      apply(NOTHING);
      setProblem(null);
      setBusy(false);
    };
  }, [spotifyConnected, active, refresh, refreshIfStale, apply]);

  // The library started something: show it without waiting for the next poll.
  useEffect(() => {
    if (!spotifyConnected || !active) return;
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      timer = setTimeout(() => void refresh(), SPOTIFY_CONFIRM_DELAYS_MS[0]);
    };
    document.addEventListener(SPOTIFY_EVENT.CHANGED, look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener(SPOTIFY_EVENT.CHANGED, look);
    };
  }, [spotifyConnected, active, refresh]);

  const durationMs = state.track?.durationMs ?? 0;
  useEffect(() => {
    if (!state.isPlaying || durationMs <= 0) return;
    const id = setInterval(() => {
      const { progressMs, at } = anchorRef.current;
      const next = Math.min(progressMs + (Date.now() - at), durationMs);
      setState((prev) => ({ ...prev, progressMs: next }));
      // The next track has started; do not wait for the next poll to show it.
      if (next >= durationMs) void refresh();
    }, SPOTIFY_TICKER_INTERVAL_MS);
    return () => clearInterval(id);
  }, [state.isPlaying, state.track?.url, durationMs, refresh]);

  /** Opens the web player and retries until it shows up as a device. */
  const playOnWebPlayer = useCallback(
    async (epoch: number): Promise<SpotifyResult<null>> => {
      setProblem({ kind: 'starting' });
      let result: SpotifyResult<null> = { ok: false, failure: 'NO_DEVICE' };
      try {
        await openSpotifyWebPlayer({ focus: false });
      } catch {
        return result;
      }
      for (let attempt = 0; attempt < SPOTIFY_DEVICE_ATTEMPTS; attempt += 1) {
        await sleep(SPOTIFY_DEVICE_RETRY_MS);
        if (epoch !== epochRef.current) break;
        result = await api.sendPlaybackCommand('play');
        if (result.ok || result.failure !== 'NO_DEVICE') break;
      }
      return result;
    },
    [api],
  );

  const confirm = useCallback(
    async (epoch: number, action: PlaybackAction, before: NowPlaying) => {
      for (const [i, delay] of SPOTIFY_CONFIRM_DELAYS_MS.entries()) {
        await sleep(delay);
        if (epoch !== epochRef.current) return;
        const result = await api.fetchNowPlaying();
        if (epoch !== epochRef.current) return;
        const last = i === SPOTIFY_CONFIRM_DELAYS_MS.length - 1;
        if (!result.ok) continue;
        const done = reflects(action, before, result.data);
        if (!done && !last) continue;
        apply(result.data);
        // Accepted but silent: the browser can keep a background web player from
        // starting audio until the user has been to its tab.
        if (!done && action === 'play') setProblem({ kind: 'NO_DEVICE', source: 'command', at: Date.now() });
        break;
      }
      settlingRef.current = false;
    },
    [api, apply],
  );

  /** `here` moves playback into WindoM's own player. */
  const control = useCallback(
    async (action: PlaybackAction, { here = false } = {}) => {
      // One command at a time: a second click must not race the first.
      if (busyRef.current) return;
      busyRef.current = true;
      settlingRef.current = true;
      const epoch = ++epochRef.current;
      const before = stateRef.current;
      setBusy(true);
      setProblem(null);
      // Show the effect of play and pause at once.
      if (action === 'play' || action === 'pause') apply({ ...before, isPlaying: action === 'play' });

      let result: SpotifyResult<null>;
      if (player && action === 'play') {
        setProblem({ kind: 'starting' });
        result = await (here ? playHere : playOrPlayHere)(deviceSpotify);
      } else {
        result = await api.sendPlaybackCommand(action);
        if (epoch === epochRef.current && !result.ok && result.failure === 'NO_DEVICE' && action === 'play') {
          result = await playOnWebPlayer(epoch);
        }
      }
      if (epoch !== epochRef.current) return;
      busyRef.current = false;
      setBusy(false);

      if (!result.ok) {
        settlingRef.current = false;
        apply(before);
        setProblem({ kind: result.failure, source: 'command', at: Date.now() });
        // The click may have failed because the screen was out of date.
        void refresh();
        return;
      }
      setProblem(null);
      await confirm(epoch, action, before);
    },
    [api, player, apply, confirm, playOnWebPlayer, refresh],
  );

  const openSpotify = useCallback(() => void openSpotifyWebPlayer({ focus: true }), []);

  return { ...state, spotifyConnected, player, problem, busy, control, openSpotify, refreshIfStale };
}

type SpotifyState = ReturnType<typeof useSpotifyState>;
const SpotifyContext = createContext<{ state: SpotifyState; register: () => () => void } | null>(null);

/**
 * One copy of the playback state for the whole new tab, so the top-bar
 * controls and the player card show the same thing from one poll. It polls
 * only while at least one of them is on screen.
 */
export function SpotifyPlaybackProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState(0);
  const state = useSpotifyState(users > 0);
  const register = useCallback(() => {
    setUsers((n) => n + 1);
    return () => setUsers((n) => n - 1);
  }, []);
  const value = useMemo(() => ({ state, register }), [state, register]);
  return createElement(SpotifyContext.Provider, { value }, children);
}

/** Spotify playback: the shared state under SpotifyPlaybackProvider, else this component's own. */
export function useSpotify(): SpotifyState {
  const shared = useContext(SpotifyContext);
  const own = useSpotifyState(!shared);
  const register = shared?.register;
  useEffect(() => register?.(), [register]);
  return shared ? shared.state : own;
}

export function useSpotifyTopTracks() {
  const { source } = useSpotifyAccess();
  const [tracks, setTracks] = useState<SpotifyTrack[]>([]);

  useEffect(() => {
    setTracks([]);
    if (!source) return;
    let live = true;
    void spotifyFor(source)
      .fetchTopTracks(10)
      .then((result) => {
        if (live && result.ok) setTracks(result.data);
      });
    return () => {
      live = false;
    };
  }, [source]);

  return { tracks };
}
