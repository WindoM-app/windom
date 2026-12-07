/**
 * chrome.storage.sync refuses writes past 120 a minute (1800 an hour), which a
 * text field or a slider reaches in seconds. The first write goes out at once;
 * writes arriving within `intervalMs` of it are merged and sent together.
 *
 * A refused write is not forgotten: its keys are sent one by one (a single item
 * over 8 KB would otherwise take the others with it), and what still fails is
 * tried again later, with the values as they are by then.
 */
type Values = Record<string, unknown>;

interface CoalescedWriter {
  /** Resolves with the outcome of the write that carries these values. */
  write: (values: Values) => Promise<boolean>;
  /** Send anything still waiting now. */
  flush: () => void;
  /** The page is going away: send what waits, and every later write at once. */
  close: () => void;
  /** The page came back (bfcache). */
  reopen: () => void;
}

interface Options {
  /** The current values of these keys, for a retry: never the stale ones that failed. */
  refresh?: (keys: string[]) => Values;
  /** Told when something is unsaved after a refusal (`true`), and when all of it got through. */
  onStatus?: (failing: boolean) => void;
}

/** Past the per-minute limit's window by the last one. */
const RETRY_MS = [5_000, 20_000, 65_000];

export function createCoalescedWriter(
  send: (values: Values) => Promise<boolean>,
  // 600ms keeps continuous input at 100 writes a minute.
  intervalMs = 600,
  { refresh, onStatus }: Options = {},
): CoalescedWriter {
  let pending: Values | null = null;
  let waiting: Array<(ok: boolean) => void> = [];
  let cooldown: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const unsaved = new Map<string, unknown>();
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const scheduleRetry = () => {
    if (retry || attempt >= RETRY_MS.length) return;
    retry = setTimeout(() => {
      retry = null;
      attempt++;
      const keys = [...unsaved.keys()];
      void deliver(refresh ? refresh(keys) : Object.fromEntries(unsaved));
    }, RETRY_MS[attempt]);
  };

  const deliver = async (values: Values): Promise<boolean> => {
    const keys = Object.keys(values);
    let failed: string[] = [];
    if (!(await send(values))) {
      failed = keys;
      if (keys.length > 1) {
        const each = await Promise.all(keys.map((k) => send({ [k]: values[k] })));
        failed = keys.filter((_, i) => !each[i]);
      }
    }
    for (const k of keys) {
      if (failed.includes(k)) unsaved.set(k, values[k]);
      else unsaved.delete(k);
    }
    if (unsaved.size === 0) attempt = 0;
    else scheduleRetry();
    onStatus?.(unsaved.size > 0);
    return failed.length === 0;
  };

  const startCooldown = () => {
    cooldown = setTimeout(() => {
      cooldown = null;
      flush();
    }, intervalMs);
  };

  const flush = () => {
    if (!pending) return;
    const values = pending;
    const resolvers = waiting;
    pending = null;
    waiting = [];
    if (cooldown) clearTimeout(cooldown);
    startCooldown();
    void deliver(values).then((ok) => resolvers.forEach((resolve) => resolve(ok)));
  };

  const write = (values: Values) => {
    // A new write is a new chance for anything given up on.
    attempt = 0;
    if (closed) return deliver(values);
    if (!cooldown) {
      startCooldown();
      return deliver(values);
    }
    pending = { ...pending, ...values };
    return new Promise<boolean>((resolve) => waiting.push(resolve));
  };

  const close = () => {
    closed = true;
    flush();
  };
  const reopen = () => {
    closed = false;
  };

  return { write, flush, close, reopen };
}
