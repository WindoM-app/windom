/**
 * Settings <-> backend sync for SettingsProvider: the debounced push of edited
 * sections, the reconcile on load, and the backend-wins re-sync on login.
 *
 * Who wins is decided by the server's revision (see lib/settings-sync.ts),
 * never by comparing this device's clock with it.
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { syncStorage } from '../lib/chrome-storage';
import { type Settings, defaultSettings } from '../types/settings';
import { getAccessToken, refreshAccessToken, apiGet, apiPut } from '../lib/api';
import { KEY_TIMESTAMPS_STORAGE_KEY } from './useSettingsCrossTab';
import {
  type DirtyMap,
  type ServerRev,
  type SettingsResponse,
  planSync,
  revisionAfterPush,
  getBaseRev,
  setBaseRev,
  getDirty,
  markDirty,
  clearDirty,
  clearAllDirty,
  getLegacyLocalUpdatedAt,
} from '../lib/settings-sync';
import { SYNC_EXCLUDE, pickSyncable, pickSections, type SetSettings } from '../lib/settings-store';
import { stripSecrets, stripSectionSecrets } from '../lib/secret-settings';
import { reconcile } from '../lib/reconcile';
import { LOOK_SECTIONS, lookOf, pickLook, stripLook, withLook } from '../lib/look';
import {
  clearConflict,
  clearSyncBase,
  getConflict,
  getSyncBase,
  nextConflict,
  raiseConflict,
  setSyncBase,
} from '../lib/conflicts';
import { createLogger } from '../lib/logger';

const log = createLogger('settings');

const PUSH_DEBOUNCE_MS = 5000;

/** Sections where writing over another device's change would lose something the user should be asked about. */
const GUARDED = new Set<string>([...LOOK_SECTIONS, 'templates']);

/** Remember what the server now holds of the look and the templates. */
async function rememberSent(sent: Partial<Settings>): Promise<void> {
  const look = pickLook(sent);
  const hasLook = Object.keys(look).length > 0;
  const saved = sent.templates?.saved;
  if (!saved && !hasLook) return;
  const base = await getSyncBase();
  await setSyncBase({
    look: hasLook ? lookOf(withLook(withLook(defaultSettings, base.look ?? {}), look)) : base.look,
    templates: saved ?? base.templates,
  });
}

/**
 * Upload sections and, when the server confirms nothing else landed in between,
 * record its new revision. `sent` is the dirty-map snapshot for these sections.
 * While a choice is pending the look stays here, and its sections stay unsent.
 */
async function pushSections(
  sections: Partial<Settings>,
  expectedBase: ServerRev | undefined,
  sent: DirtyMap,
): Promise<void> {
  const held = (await nextConflict()) !== null;
  const body = held ? stripLook(pickSyncable(sections)) : pickSyncable(sections);
  if (!Object.keys(body).length) return;
  const res = await apiPut<SettingsResponse<Partial<Settings>>>('/settings', body);
  const rev = revisionAfterPush(expectedBase, res);
  if (rev !== undefined) await setBaseRev(rev);
  await rememberSent(body);
  const unsent = held ? (LOOK_SECTIONS as string[]) : [];
  await clearDirty(Object.fromEntries(Object.entries(sent).filter(([s]) => !unsent.includes(s))));
}

interface SettingsBackendSync {
  /** Reconcile the settings with the backend; `backendWins` on login. */
  syncWithBackend: (backendWins?: boolean) => Promise<void>;
  /** Queue sections for the debounced upload. */
  queuePush: (delta: Partial<Settings>) => void;
  /** Record sections as edited here and not yet acknowledged by the server. */
  markUnsynced: (sections: string[]) => Promise<void>;
}

export function useSettingsBackendSync(
  setSettings: SetSettings,
  settingsRef: RefObject<Settings>,
  stamp: (sections: string[]) => Record<string, number>,
  initialLoad: Promise<void>,
  persist: (values: Record<string, unknown>) => Promise<boolean>,
): SettingsBackendSync {
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDeltaRef = useRef<Partial<Settings>>({});
  /** One reconcile at a time: two at once would each merge what the other is writing. */
  const syncingRef = useRef<Promise<void>>(Promise.resolve());

  const markUnsynced = useCallback(
    (sections: string[]) => markDirty(sections.filter((k) => !SYNC_EXCLUDE.has(k as keyof Settings))),
    [],
  );

  const reconcileOnce = useCallback(
    async (backendWins: boolean) => {
      try {
        const token = await getAccessToken();
        if (!token) return;

        const res = await apiGet<SettingsResponse<Partial<Settings> & { _updatedAt?: number }>>('/settings');
        const data = res.data;
        const serverRev = res.updatedAt;
        // Read after the answer: an edit made while it was on its way is part of what this device holds.
        const localSettings = settingsRef.current as Settings;
        const syncableSections = Object.keys(pickSyncable(localSettings));
        const [baseRev, dirty, legacyLocalUpdatedAt] = await Promise.all([
          getBaseRev(),
          getDirty(),
          getLegacyLocalUpdatedAt(),
        ]);
        const dirtySections = Object.keys(dirty).filter((k) => syncableSections.includes(k));

        const plan = planSync({
          backendEmpty: !data || Object.keys(data).length === 0,
          backendWins,
          serverRev,
          baseRev,
          dirtySections,
          legacyLocalUpdatedAt,
          syncableSections,
        });

        if (plan.kind === 'push-all') {
          await clearConflict('account');
          await pushSections(pickSyncable(localSettings), serverRev ?? null, dirty);
          return;
        }

        if (plan.kind === 'push-dirty') {
          if (dirtySections.length > 0) {
            await pushSections(
              pickSections(localSettings, dirtySections),
              serverRev,
              pickSections(dirty, dirtySections) as DirtyMap,
            );
          } else if (!(await getSyncBase()).look) {
            await rememberSent(pickSyncable(localSettings));
          }
          return;
        }

        // pull: adopt the server copy, except what this device must keep or the user must choose.
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _updatedAt: _, ...rawBackendSettings } = data ?? {};
        const remote = Object.fromEntries(
          Object.entries(rawBackendSettings)
            .filter(([k]) => k in defaultSettings)
            .map(([k, v]) => [k, stripSectionSecrets(k, v)]), // an old server copy must not overwrite the local key
        ) as Partial<Settings>;

        const [base, pending, stamps] = await Promise.all([
          getSyncBase(),
          backendWins ? null : getConflict('account'),
          syncStorage.get<Record<string, number>>(KEY_TIMESTAMPS_STORAGE_KEY, {}),
        ]);
        const result = reconcile({
          local: settingsRef.current as Settings,
          remote,
          signIn: backendWins,
          base,
          pending: !!pending,
          keepLocal: plan.keepLocal,
        });

        // Recorded before anything is written: from here on the look is held.
        if (result.conflict) {
          await raiseConflict({
            kind: 'account',
            other: result.conflict,
            otherAt: typeof serverRev === 'number' ? serverRev : undefined,
            liveAt: pending ? pending.liveAt : Math.max(stamps.layout ?? 0, stamps.clock ?? 0) || undefined,
          });
        } else await clearConflict('account');

        setSettings((prev) => {
          const next = { ...result.merged };
          // Keep SYNC_EXCLUDE sections from current state (not from merged backend)
          for (const key of SYNC_EXCLUDE) (next as unknown as Record<string, unknown>)[key] = prev[key];
          return next;
        });

        const storable = stripSecrets(
          Object.fromEntries(Object.entries(result.merged).filter(([k]) => !SYNC_EXCLUDE.has(k as keyof Settings))),
        );
        // Stamped, or tabs holding an older stamp would ignore the pulled copy.
        const stored = await persist({
          ...(storable as unknown as Record<string, unknown>),
          [KEY_TIMESTAMPS_STORAGE_KEY]: stamp(Object.keys(storable)),
        });

        // We have now seen everything up to serverRev - unless it could not be kept, so the next load pulls again.
        if (stored) {
          await setSyncBase(result.base);
          if (typeof serverRev === 'number') await setBaseRev(serverRev);
        }
        if (backendWins) await clearAllDirty();

        const keys = Object.keys(result.push);
        if (keys.length > 0) {
          // Marked first, so an upload that fails is retried by the next load.
          await markDirty(keys);
          // A copy that could not be stored is not recorded as seen: no expected revision.
          await pushSections(
            result.push,
            stored ? serverRev : undefined,
            pickSections(await getDirty(), keys) as DirtyMap,
          );
        }
      } catch (err) {
        log.warn('Backend sync failed - staying on local:', err);
      }
    },
    [setSettings, settingsRef, stamp, persist],
  );

  const syncWithBackend = useCallback(
    (backendWins = false) => {
      const run = syncingRef.current.then(() => reconcileOnce(backendWins));
      syncingRef.current = run;
      return run;
    },
    [reconcileOnce],
  );

  // Debounced push to backend - accumulates changed sections and pushes only the delta.
  // A push that never happens (tab closed, offline) leaves its sections dirty, and
  // the next load pushes them.
  const queuePush = useCallback(
    (delta: Partial<Settings>) => {
      pendingDeltaRef.current = { ...pendingDeltaRef.current, ...delta };
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
      pushTimerRef.current = setTimeout(async () => {
        const toSend = pickSyncable(pendingDeltaRef.current);
        pendingDeltaRef.current = {};
        if (Object.keys(toSend).length === 0) return;
        try {
          // The token lives 15 minutes; an edit in an older tab has to renew it.
          const token = (await getAccessToken()) ?? (await refreshAccessToken());
          if (!token) return;
          const [base, dirty] = await Promise.all([getBaseRev(), getDirty()]);
          if (typeof base === 'number' && Object.keys(toSend).some((k) => GUARDED.has(k))) {
            const now = await apiGet<SettingsResponse<unknown>>('/settings');
            // Another device wrote since: merge or ask instead of writing over it.
            if (typeof now?.updatedAt === 'number' && now.updatedAt !== base) {
              await syncWithBackend();
              return;
            }
          }
          await pushSections(toSend, base, pickSections(dirty, Object.keys(toSend)) as DirtyMap);
        } catch (err) {
          log.error('Failed to push settings to backend:', err);
        }
      }, PUSH_DEBOUNCE_MS);
    },
    [syncWithBackend],
  );

  // Signing out ends any question about that account.
  useEffect(() => {
    const onLogout = () => {
      void clearConflict('account');
      void clearSyncBase();
    };
    window.addEventListener('windom-auth-logout', onLogout);
    return () => window.removeEventListener('windom-auth-logout', onLogout);
  }, []);

  // Re-sync when auth lands. On a sign-in the account and this device are merged, or the user is asked.
  // A restored session reconciles by revision, so unsent edits made here are kept.
  useEffect(() => {
    const handler = async (e: Event) => {
      const detail = (e as CustomEvent<{ name?: string; restore?: boolean }>).detail;
      const authName = detail?.name ?? '';
      if (detail?.restore) {
        // Restore can beat the initial load, which may still be migrating storage.
        await initialLoad;
        await syncWithBackend();
      } else {
        await syncWithBackend(true);
      }
      if (!authName) return;
      setSettings((s) => {
        if (s.general.userName !== defaultSettings.general.userName) return s;
        const firstName = authName.split(' ')[0];
        void syncStorage.set('general', { ...s.general, userName: firstName });
        void markDirty(['general']);
        return { ...s, general: { ...s.general, userName: firstName } };
      });
    };
    window.addEventListener('windom-auth-login', handler);
    return () => window.removeEventListener('windom-auth-login', handler);
  }, [syncWithBackend, setSettings, initialLoad]);

  return { syncWithBackend, queuePush, markUnsynced };
}
