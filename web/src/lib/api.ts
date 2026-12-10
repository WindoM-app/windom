import { localStore as chromeLocal } from './chrome-storage';
import { createLogger } from './logger';

const log = createLogger('auth');
const refreshLog = createLogger('auth:refresh');

// Injected at build time via vite.config.ts define
declare const __BACKEND_URL__: string;
const BASE_URL = typeof __BACKEND_URL__ !== 'undefined' ? __BACKEND_URL__ : 'http://localhost:8080';

const ACCESS_TOKEN_KEY = 'windom_access_token';
const LEGACY_REFRESH_TOKEN_KEY = 'windom_refresh_token';
/** How far this device's clock runs ahead of the server's, in ms, measured when the token arrived. */
const CLOCK_SKEW_KEY = 'windom_clock_skew_ms';

// ── JWT expiry helper ───────────────────────────────────────────────────────

/** Decode the JWT payload (no signature verification) to read a time claim, in ms. */
function parseJwtTimeMs(token: string, claim: 'exp' | 'iat'): number | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const value = (JSON.parse(json) as Record<string, unknown>)[claim];
    return typeof value === 'number' ? value * 1000 : null;
  } catch {
    // Silent on purpose: a malformed token is an expected input here, not a
    // fault. null means "unknown expiry" and callers treat it as expired.
    return null;
  }
}

export function parseJwtExpMs(token: string): number | null {
  return parseJwtTimeMs(token, 'exp');
}

/**
 * Returns true if the token is expired or will expire within the given buffer.
 * `exp` is on the server's clock, so `skewMs` brings this device's clock onto it.
 */
export function isTokenExpired(token: string, bufferMs = 30_000, skewMs = 0): boolean {
  const expMs = parseJwtExpMs(token);
  if (!expMs) return true; // can't parse → treat as expired
  return Date.now() - skewMs > expMs - bufferMs;
}

// ── Token storage (chrome.storage.local only - never sync) ─────────────────

/**
 * Returns the stored access token only if it's still valid (not expired).
 * Returns null if missing or expired so callers know they need a refresh.
 */
export async function getAccessToken(): Promise<string | null> {
  const token = await chromeLocal.get<string | null>(ACCESS_TOKEN_KEY, null);
  if (!token) return null;

  if (isTokenExpired(token, undefined, await clockSkewMs())) {
    log.debug('Stored access token is expired - treating as null');
    return null;
  }

  return token;
}

const clockSkewMs = () => chromeLocal.get<number>(CLOCK_SKEW_KEY, 0);

/** Takes a token straight from the server: its `iat` against our clock is the skew. */
export async function setAccessToken(token: string): Promise<void> {
  const issuedMs = parseJwtTimeMs(token, 'iat');
  // Before the token, so no reader sees a new token with the old skew.
  await chromeLocal.set(CLOCK_SKEW_KEY, issuedMs === null ? 0 : Date.now() - issuedMs);
  await chromeLocal.set(ACCESS_TOKEN_KEY, token);
}

export async function clearAccessToken(): Promise<void> {
  await chromeLocal.set(ACCESS_TOKEN_KEY, null);
}

/** Remove refresh tokens stored by versions predating HttpOnly-cookie-only auth. */
export async function purgeLegacyRefreshToken(): Promise<void> {
  await chromeLocal.set(LEGACY_REFRESH_TOKEN_KEY, null);
}

// ── Refresh ─────────────────────────────────────────────────────────────────

const REFRESH_LOCK_KEY = 'windom_refresh_lock';

/**
 * Why the last refresh attempt failed, when it did.
 *
 * A failed refresh used to mean one thing: the session is over, log out. A 429
 * is not that. `/auth/refresh` allows 5 attempts per 15 minutes, and once that
 * budget is spent every further call returns 429 - so treating it as an expired
 * session logged the user out at exactly the moment they were being throttled,
 * which is how signing in succeeded and then immediately undid itself.
 *
 * Read only straight after awaiting `refreshAccessToken`: the single-flight
 * promise means the value still describes the attempt just awaited.
 */
let lastRefreshTransient = false;

/** True when the last refresh failed without saying anything about the session: 429, 5xx or no network. */
function refreshFailedTransiently(): boolean {
  return lastRefreshTransient;
}

/**
 * Routes whose 401 belongs to a third-party token rather than to our session.
 *
 * These call Google, Spotify and GitHub on the user's behalf, so a 401 from one
 * means that provider's grant needs reconnecting - `/calendar/events` says so
 * outright: "Could not refresh Google token. Please reconnect." Rotating our
 * own session cannot help, and attempting it is what exhausted the refresh
 * budget and produced the logout-on-sign-in.
 *
 * `/oauth/*` is deliberately absent: those run under our session, so a 401
 * there is genuinely ours.
 */
const PROVIDER_ROUTES = ['/calendar', '/spotify', '/gmail', '/github'];

export function isProviderRoute(path: string): boolean {
  const route = path.split('?')[0] ?? '';
  return PROVIDER_ROUTES.some((p) => route === p || route.startsWith(`${p}/`));
}
const REFRESH_LOCK_TTL_MS = 45_000; // tolerate slow provider/network responses across tabs
const LOCK_POLL_MS = 200;
/** How long a 401 waits for a tab that won a concurrent refresh to store its token. */
const ROTATED_COOKIE_WAIT_MS = 250;

let refreshPromise: Promise<string | null> | null = null;

/**
 * Who holds the cross-tab refresh lock in chrome.storage.local, and since when.
 * A bare number is the format before owners (a timestamp); it still counts as held.
 */
type RefreshLock = { at: number; owner: string } | number | null;

const lockTime = (lock: RefreshLock): number => (typeof lock === 'number' ? lock : (lock?.at ?? 0));
const isOwnedBy = (lock: RefreshLock, owner: string): boolean => typeof lock === 'object' && lock?.owner === owner;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Takes the lock for this attempt: its owner id, or null while another tab holds it. */
async function acquireRefreshLock(): Promise<string | null> {
  const now = Date.now();
  const existing = await chromeLocal.get<RefreshLock>(REFRESH_LOCK_KEY, null);
  if (existing && now - lockTime(existing) < REFRESH_LOCK_TTL_MS) return null;
  const owner = crypto.randomUUID();
  await chromeLocal.set(REFRESH_LOCK_KEY, { at: now, owner });
  // Last writer wins in storage.local: read back to see whether the last writer was us.
  // An owner id, not the timestamp, so two tabs writing in the same millisecond cannot both win.
  return isOwnedBy(await chromeLocal.get<RefreshLock>(REFRESH_LOCK_KEY, null), owner) ? owner : null;
}

/** Releases the lock only while this attempt still holds it - never another tab's (#audit V3). */
async function releaseRefreshLock(owner: string): Promise<void> {
  if (isOwnedBy(await chromeLocal.get<RefreshLock>(REFRESH_LOCK_KEY, null), owner)) {
    await chromeLocal.set(REFRESH_LOCK_KEY, null);
  }
}

async function freshStoredToken(): Promise<string | null> {
  const stored = await chromeLocal.get<string | null>(ACCESS_TOKEN_KEY, null);
  return stored && !isTokenExpired(stored, undefined, await clockSkewMs()) ? stored : null;
}

/** Another tab is refreshing: its token, once stored, or null when it gave up or timed out. */
async function waitForOtherTab(): Promise<string | null> {
  refreshLog.debug('Another tab holds the refresh lock - polling...');
  const deadline = Date.now() + REFRESH_LOCK_TTL_MS;
  while (Date.now() < deadline) {
    await sleep(LOCK_POLL_MS);
    const token = await freshStoredToken();
    if (token) return token;
    // Lock released: the winning tab finished; one last look below.
    if (!(await chromeLocal.get<RefreshLock>(REFRESH_LOCK_KEY, null))) break;
  }
  return freshStoredToken();
}

/** Announces why the session ended, from the error body's code when there is one. */
async function reportSessionEnd(res: Response): Promise<void> {
  try {
    const err = (await res.json()) as { code?: string };
    refreshLog.warn('Error code:', err.code);
    const event = err.code === 'SESSION_LIMIT_REACHED' ? 'windom-session-limit' : 'windom-session-expired';
    window.dispatchEvent(new CustomEvent(event));
  } catch (parseErr) {
    // A non-JSON error body (a proxy page, an empty 502) carries no code to act on;
    // the refresh still fails.
    refreshLog.debug('Error body was not JSON:', parseErr);
  }
}

/** A refresh the server refused: a token another tab got meanwhile, or null. */
async function refusedRefresh(res: Response): Promise<string | null> {
  refreshLog.warn(`Failed with HTTP ${res.status}`);

  // Being throttled, or a server fault, says nothing about whether the session is still
  // good, so neither may raise session-expired. Null still fails this attempt - callers
  // simply must not read it as "log out".
  if (res.status === 429 || res.status >= 500) {
    lastRefreshTransient = true;
    if (res.status === 429) refreshLog.warn('Rate limited - keeping the session and backing off');
    return null;
  }

  // Another tab may have won a concurrent refresh (cookie already rotated): use its token.
  if (res.status === 401) {
    await sleep(ROTATED_COOKIE_WAIT_MS);
    const token = await freshStoredToken();
    if (token) {
      refreshLog.debug('Found valid token stored by another tab - using it');
      return token;
    }
  }

  await reportSessionEnd(res);
  // Do NOT call clearAccessToken() here - another tab may have just stored a fresh token.
  // The expired-token guard in getAccessToken() handles cleanup on the next read.
  return null;
}

async function doRefresh(): Promise<string | null> {
  // Describes this attempt only, so it is cleared before the attempt begins.
  lastRefreshTransient = false;

  let owner = await acquireRefreshLock();
  if (!owner) {
    const token = await waitForOtherTab();
    if (token) {
      refreshLog.debug('Using token stored by winning tab');
      return token;
    }
    refreshLog.debug('Winning tab did not produce a fresh token - proceeding');
    // Hold the lock ourselves when it is free now; if a third tab took it, go ahead
    // without it rather than wait a second time - but then never release it.
    owner = await acquireRefreshLock();
  }

  refreshLog.debug('Sending refresh request...');
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (!res.ok) return await refusedRefresh(res);

    const data = (await res.json()) as { accessToken: string };
    await setAccessToken(data.accessToken);
    refreshLog.debug('Success - new access token stored');
    return data.accessToken;
  } catch (err) {
    refreshLog.error('Network error:', err);
    lastRefreshTransient = true;
    return null;
  } finally {
    if (owner) await releaseRefreshLock(owner);
  }
}

/** Refresh the access token exactly once even if called concurrently within this tab. */
export async function refreshAccessToken(): Promise<string | null> {
  refreshPromise ??= doRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

// ── Core fetch wrapper ──────────────────────────────────────────────────────

type LogoutCallback = () => void;
let _onLogout: LogoutCallback | null = null;

export function setLogoutCallback(cb: LogoutCallback) {
  _onLogout = cb;
}

function triggerLogout() {
  clearAccessToken();
  _onLogout?.();
}

export async function apiFetch(path: string, options: RequestInit = {}, _retry = true): Promise<Response> {
  const token = await getAccessToken();

  const hasBody = options.body !== undefined && options.body !== null;

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch (err) {
    // The caller reports the friendly message below; keep the raw failure for
    // debugging. It cannot ride along as `cause`: tsconfig's lib is ES2020,
    // which predates the Error options argument.
    log.debug(`Network error on ${path}:`, err);
    // eslint-disable-next-line preserve-caught-error -- see above
    throw new Error('Network error - check your connection and try again.');
  }

  if (res.status === 401 && _retry) {
    // A 401 does not always mean our session died. The integration routes return
    // one when the *provider's* token cannot be refreshed - /calendar/events
    // answers "Could not refresh Google token. Please reconnect." - and no
    // amount of refreshing our own session fixes that.
    //
    // Refreshing anyway was self-defeating. Calendar, Spotify and Gmail each
    // 401 independently, each 401 drove another refresh, and five of those
    // exhausted the endpoint's 15-minute budget within seconds. The resulting
    // 429 was then read as an expired session, so a successful sign-in ended in
    // an immediate logout.
    //
    // Discriminated by route rather than by whether our own token looks valid:
    // a session revoked server-side still parses as valid, and that case must
    // keep its refresh-then-logout path.
    // With no token sent (it had expired in a long-open tab) the 401 is ours
    // whatever the route, and only a refresh can fix it.
    if (token && isProviderRoute(path)) {
      log.debug(`401 on ${path} - provider token, not a session problem`);
      return res;
    }

    log.debug(`401 on ${path} - attempting token refresh`);
    const newToken = await refreshAccessToken();
    if (newToken) {
      log.debug(`Refresh succeeded - retrying ${path}`);
      return apiFetch(path, options, false);
    }

    // Unavailable is not expired. Logging out here would end the session over a
    // fault that clears on its own.
    if (refreshFailedTransiently()) {
      log.warn('Refresh is unavailable - keeping the session');
      return res;
    }

    log.warn(`Refresh failed - triggering logout`);
    triggerLogout();
  }

  return res;
}

// ── Typed helpers ───────────────────────────────────────────────────────────

/** A failed API call: the server's message, the HTTP status and its `code` (EMAIL_NOT_VERIFIED, ...) when it sent one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { message?: string; error?: string; code?: string };
    throw new ApiError(payload.message ?? payload.error ?? `Request failed (${res.status})`, res.status, payload.code);
  }
  try {
    return (await res.json()) as T;
  } catch {
    // A 200 with a body that is not JSON (a captive portal, a proxy error page): say so plainly.
    throw new ApiError('The server sent an unexpected response. Try again in a moment.', res.status);
  }
}

/**
 * One JSON request: the parsed body on success; otherwise an ApiError carrying the
 * server's message (or its error code, or the status).
 */
async function apiJson<T>(path: string, method: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    method === 'GET' ? {} : { method, body: body === undefined ? undefined : JSON.stringify(body) };
  return parseJson<T>(await apiFetch(path, init));
}

/**
 * A GET on a public endpoint: no token and no cookie, so never a refresh or a logout,
 * whatever the session is doing. Browsing the community gallery works signed out.
 */
export async function apiGetPublic<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`);
  } catch (err) {
    log.debug(`Network error on ${path}:`, err);
    // eslint-disable-next-line preserve-caught-error -- tsconfig's lib predates Error cause
    throw new Error('Network error - check your connection and try again.');
  }
  return parseJson<T>(res);
}

export const apiGet = <T>(path: string): Promise<T> => apiJson<T>(path, 'GET');
export const apiPost = <T>(path: string, body?: unknown): Promise<T> => apiJson<T>(path, 'POST', body);
export const apiPut = <T>(path: string, body?: unknown): Promise<T> => apiJson<T>(path, 'PUT', body);
export const apiPatch = <T>(path: string, body?: unknown): Promise<T> => apiJson<T>(path, 'PATCH', body);
export const apiDelete = <T>(path: string): Promise<T> => apiJson<T>(path, 'DELETE');
