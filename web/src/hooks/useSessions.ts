import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, apiGet } from '../lib/api';
import { orderSessions, plural, type Session } from '../utils/sessions';

/** What one sign-out request reports back: the message to show, and how the list changes. */
interface Outcome {
  error?: string;
  notice?: string;
  keep?: (session: Session) => boolean;
}

/**
 * This account's signed-in sessions (#ActiveSessions): the list, loading and
 * error state, and the two ways to end sessions. One request at a time.
 */
export function useSessions() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  /** The session being revoked, 'others', or null. */
  const [pending, setPending] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const data = await apiGet<{ sessions: Session[] }>('/me/sessions');
        if (active) setSessions(orderSessions(data.sessions));
      } catch {
        if (active) setError('Could not load sessions. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [reload]);

  const refresh = useCallback(() => {
    setNotice('');
    setReload((value) => value + 1);
  }, []);

  /** Runs one confirmed sign-out request; `offline` is the message when the request itself fails. */
  const run = useCallback(async (id: string, request: () => Promise<Outcome>, offline: string) => {
    if (busy.current) return;
    busy.current = true;
    setPending(id);
    setError('');
    setNotice('');
    try {
      const { error: failed, notice: done, keep } = await request();
      if (failed) setError(failed);
      if (done) setNotice(done);
      if (keep) setSessions((current) => current.filter(keep));
    } catch {
      setError(offline);
    } finally {
      busy.current = false;
      setPending(null);
    }
  }, []);

  const revoke = useCallback(
    async (session: Session) => {
      if (busy.current) return;
      const label = session.device ?? 'Unknown device';
      if (!window.confirm(`Sign out ${label}? It may keep access for up to 15 minutes.`)) return;
      await run(
        session.id,
        async () => {
          const response = await apiFetch(`/me/sessions/${encodeURIComponent(session.id)}`, { method: 'DELETE' });
          if (response.status === 404)
            return { error: 'This session has changed or ended. Refresh the list before trying again.' };
          if (!response.ok) return { error: 'Could not revoke this session. Please try again.' };
          return { notice: `Signed out ${label}.`, keep: (item) => item.id !== session.id };
        },
        'Could not revoke this session. Check your connection and try again.',
      );
    },
    [run],
  );

  const revokeOthers = useCallback(async () => {
    if (busy.current) return;
    const others = sessions.filter((session) => !session.current).length;
    const sure = window.confirm(
      `Sign out ${plural(others, 'other session', 'other sessions')}? They may keep access for up to 15 minutes.`,
    );
    if (!sure) return;
    await run(
      'others',
      async () => {
        const response = await apiFetch('/me/sessions?others=true', { method: 'DELETE' });
        if (response.status === 409)
          return { error: 'This device’s session could not be identified. Sign out and back in, then try again.' };
        if (!response.ok) return { error: 'Could not sign out the other sessions. Please try again.' };
        const { revoked } = (await response.json()) as { revoked: number };
        return {
          notice: `Signed out ${plural(revoked, 'other session', 'other sessions')}.`,
          keep: (session) => session.current === true,
        };
      },
      'Could not sign out the other sessions. Check your connection and try again.',
    );
  }, [run, sessions]);

  return { sessions, loading, error, notice, pending, refresh, revoke, revokeOthers };
}
