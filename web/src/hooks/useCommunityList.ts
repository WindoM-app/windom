import { useCallback, useEffect, useRef, useState } from 'react';
import { listCommunity, type CommunitySummary, type Sort } from '../lib/community-templates';

const SEARCH_DEBOUNCE_MS = 300;

interface State {
  items: CommunitySummary[];
  next: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
}

/** More items without the ones already listed: a template whose likes changed between two pages can come up again. */
function appendNew(have: CommunitySummary[], more: CommunitySummary[]): CommunitySummary[] {
  const seen = new Set(have.map((t) => t.id));
  return [...have, ...more.filter((t) => !seen.has(t.id))];
}

const FIRST: State = { items: [], next: null, loading: true, loadingMore: false, error: null };

/**
 * The community list for a search and a sort: the first page when either changes (the search
 * waits for a pause in typing), more on request through the server's cursor. A slow answer for
 * an earlier search never replaces a newer one.
 */
export function useCommunityList(query: string, sort: Sort) {
  const [state, setState] = useState<State>(FIRST);
  const [debounced, setDebounced] = useState(query);
  const [reload, setReload] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const mine = ++seq.current;
    setState(FIRST);
    listCommunity({ q: debounced, sort })
      .then((page) => {
        if (mine === seq.current) setState({ ...FIRST, loading: false, items: page.items, next: page.nextCursor });
      })
      .catch((err: unknown) => {
        if (mine === seq.current)
          setState({
            ...FIRST,
            loading: false,
            error: err instanceof Error ? err.message : 'Could not load templates.',
          });
      });
  }, [debounced, sort, reload]);

  const more = useCallback(() => {
    const cursor = state.next;
    if (!cursor || state.loadingMore) return;
    const mine = seq.current;
    setState((s) => ({ ...s, loadingMore: true, error: null }));
    listCommunity({ q: debounced, sort, cursor })
      .then((page) => {
        if (mine === seq.current)
          setState((s) => ({ ...s, loadingMore: false, items: appendNew(s.items, page.items), next: page.nextCursor }));
      })
      .catch((err: unknown) => {
        if (mine === seq.current)
          setState((s) => ({
            ...s,
            loadingMore: false,
            error: err instanceof Error ? err.message : 'Could not load more.',
          }));
      });
  }, [state.next, state.loadingMore, debounced, sort]);

  const retry = useCallback(() => setReload((n) => n + 1), []);
  const setLikes = useCallback(
    (id: string, likes: number) =>
      setState((s) => ({ ...s, items: s.items.map((t) => (t.id === id ? { ...t, likes } : t)) })),
    [],
  );

  return { ...state, more, retry, setLikes, searching: debounced.trim() !== '' };
}
