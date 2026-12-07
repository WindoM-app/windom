import { createContext, useContext, useState, useEffect, useCallback, type ReactNode, useMemo } from 'react';
import {
  apiGet,
  apiPost,
  getAccessToken,
  setAccessToken as storeAccessToken,
  clearAccessToken,
  purgeLegacyRefreshToken,
  refreshAccessToken,
  setLogoutCallback,
} from '../lib/api';
import { createLogger } from '../lib/logger';

const log = createLogger('auth');
const initLog = createLogger('auth:init');

const AUTH_REFRESH_TIMEOUT_MS = 5_000;
const ME_TIMEOUT_MS = 5_000;

interface User {
  id: string;
  email: string | null;
  name: string;
  hasPassword: boolean;
  emailVerified: boolean;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  authLoading: boolean;
  sessionExpired: boolean;
  sessionLimitReached: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithToken: (accessToken: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionLimitReached, setSessionLimitReached] = useState(false);

  const logout = useCallback(async () => {
    try {
      await apiPost('/auth/logout');
    } catch (err) {
      // Best effort: the local session is cleared below regardless, but a
      // failed server logout leaves the refresh cookie's session alive.
      log.warn('Server logout failed - clearing the local session anyway:', err);
    }
    await clearAccessToken();
    await purgeLegacyRefreshToken();
    window.dispatchEvent(new CustomEvent('windom-auth-logout'));
    setUser(null);
    setAccessToken(null);
    setSessionLimitReached(false);
  }, []);

  // Register the logout callback so apiFetch can trigger it on 401
  useEffect(() => {
    setLogoutCallback(() => {
      log.warn('Logout triggered by failed token refresh (401)');
      void purgeLegacyRefreshToken();
      setUser(null);
      setAccessToken(null);
    });
  }, []);

  // Listen for session hard-expiry (renewal cap reached) to show re-login message
  useEffect(() => {
    const handler = () => {
      log.warn('Session expired (renewal cap reached) - user must re-login');
      setUser(null);
      setAccessToken(null);
      setSessionExpired(true);
    };
    window.addEventListener('windom-session-expired', handler);
    return () => window.removeEventListener('windom-session-expired', handler);
  }, []);

  // Listen for the session renewal cap being reached
  useEffect(() => {
    const handler = () => {
      log.warn('Session renewal cap reached - user must sign in again');
      setUser(null);
      setAccessToken(null);
      setSessionLimitReached(true);
    };
    window.addEventListener('windom-session-limit', handler);
    return () => window.removeEventListener('windom-session-limit', handler);
  }, []);

  // On mount: check if we already have a token or can refresh.
  // Uses a 5s timeout so a missing backend doesn't stall the Account tab.
  useEffect(() => {
    async function init() {
      initLog.debug('Starting auth init...');
      try {
        await purgeLegacyRefreshToken();
        let token = await getAccessToken();
        if (token) {
          initLog.debug('Valid stored access token found');
        } else {
          initLog.debug('No valid stored token - attempting silent refresh');
          // Try silent refresh - race against a 5s timeout
          token = await Promise.race([
            refreshAccessToken(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), AUTH_REFRESH_TIMEOUT_MS)),
          ]);
          if (token) {
            initLog.debug('Silent refresh succeeded');
          } else {
            initLog.debug('Silent refresh failed or timed out - user stays unauthenticated');
          }
        }
        if (token) {
          setAccessToken(token);
          try {
            const me = await Promise.race([
              apiGet<User>('/me'),
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('me_timeout')), ME_TIMEOUT_MS)),
            ]);
            setUser(me);
            initLog.debug('User loaded:', me.email ?? me.name);
            // `restore`: an existing session, not a sign-in. Local edits survive it.
            window.dispatchEvent(new CustomEvent('windom-auth-login', { detail: { name: me.name, restore: true } }));
          } catch (err) {
            initLog.error('/me failed - clearing token:', err);
            await clearAccessToken();
          }
        }
      } catch (err) {
        // Silently fail - user stays unauthenticated
        initLog.error('Unexpected error:', err);
      }
      setLoading(false);
      initLog.debug('Done');
    }
    init();
  }, []);

  /** Signed in with a token from any route (password, Google, a verified email): store it and load the user. */
  const loginWithToken = useCallback(async (accessToken: string) => {
    await storeAccessToken(accessToken);
    setAccessToken(accessToken);
    const me = await apiGet<User>('/me');
    setUser(me);
    setSessionExpired(false);
    setSessionLimitReached(false);
    window.dispatchEvent(new CustomEvent('windom-auth-login', { detail: { name: me.name } }));
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await apiPost<{ accessToken: string }>('/auth/login', { email, password });
      await loginWithToken(data.accessToken);
    },
    [loginWithToken],
  );

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      authLoading: loading,
      sessionExpired,
      sessionLimitReached,
      login,
      loginWithToken,
      logout,
      updateUser,
    }),
    [user, accessToken, loading, sessionExpired, sessionLimitReached, login, loginWithToken, logout, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
