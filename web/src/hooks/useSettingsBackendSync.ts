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
import { createLogger } from '../lib/logger';

/**
 * One section of the server copy over the local one. `integrations` holds one object
 * per provider, merged one level deeper: a server copy that lacks some of a provider's
 * keys (saved by an older server or extension) must not erase them here.
 */
function mergeSection(section: keyof Settings, local: object, remote: object): object {
  const merged: Record<string, unknown> = { ...local, ...remote };
  if (section === 'integrations') {
    for (const [provider, fields] of Object.entries(remote)) {
      merged[provider] = { ...(local as Record<string, object>)[provider], ...(fields as object) };
    }
  }
  return merged;
}

const log = createLogger('settings');

const PUSH_DEBOUNCE_MS = 5000;

/**
 * Upload sections and, when the server confirms nothing else landed in between,
 * record its new revision. `sent` is the dirty-map snapshot for these sections.
 */
async function pushSections(
  sections: Partial<Settings>,
  expectedBase: ServerRev | undefined,
  sent: DirtyMap,
): Promise<void> {
  const res = await apiPut<SettingsResponse<Partial<Settings>>>('/settings', pickSyncable(sections));
  const rev = revisionAfterPush(expectedBase, res);
  if (rev !== undefined) await setBaseRev(rev);
  await clearDirty(sent);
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

  // Debounced push to backend - accumulates changed sections and pushes only the delta.
  // A push that never happens (tab closed, offline) leaves its sections dirty, and
  // the next load pushes them.
  const queuePush = useCallback((delta: Partial<Settings>) => {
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
        await pushSections(toSend, base, pickSections(dirty, Object.keys(toSend)) as DirtyMap);
      } catch (err) {
        log.error('Failed to push settings to backend:', err);
      }
    }, PUSH_DEBOUNCE_MS);
  }, []);

  const markUnsynced = useCallback(
    (sections: string[]) => markDirty(sections.filter((k) => !SYNC_EXCLUDE.has(k as keyof Settings))),
    [],
  );

  const syncWithBackend = useCallback(
    async (backendWins = false) => {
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
          }
          return;
        }

        // pull: adopt the server copy, except the sections this device must keep.
        const keepLocal = new Set(plan.keepLocal);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { _updatedAt: _, ...rawBackendSettings } = data ?? {};
        const backendSettings = Object.fromEntries(
          Object.entries(rawBackendSettings)
            .filter(([k]) => k in defaultSettings)
            .map(([k, v]) => [k, stripSectionSecrets(k, v)]), // an old server copy must not overwrite the local key
        ) as Partial<Settings>;

        // Deep-merge backend sections into local (backend wins on conflicts)
        const merged = { ...localSettings } as Settings;
        for (const [sectionKey, sectionVal] of Object.entries(backendSettings)) {
          if (sectionVal && typeof sectionVal === 'object' && sectionKey in merged) {
            const k = sectionKey as keyof Settings;
            if (!SYNC_EXCLUDE.has(k) && !keepLocal.has(sectionKey)) {
              (merged as unknown as Record<string, unknown>)[k] = mergeSection(
                k,
                (localSettings as unknown as Record<string, object>)[k],
                sectionVal,
              );
            }
          }
        }

        setSettings((prev) => {
          const result = { ...merged } as Settings;
          // Keep SYNC_EXCLUDE sections from current state (not from merged backend)
          for (const key of SYNC_EXCLUDE) {
            (result as unknown as Record<string, unknown>)[key] = prev[key];
          }
          return result;
        });

        const storable = stripSecrets(
          Object.fromEntries(Object.entries(merged).filter(([k]) => !SYNC_EXCLUDE.has(k as keyof Settings))),
        );
        // Stamped, or tabs holding an older stamp would ignore the pulled copy.
        const stored = await persist({
          ...(storable as unknown as Record<string, unknown>),
          [KEY_TIMESTAMPS_STORAGE_KEY]: stamp(Object.keys(storable)),
        });

        // We have now seen everything up to serverRev - unless it could not be kept, so the next load pulls again.
        if (stored && typeof serverRev === 'number') await setBaseRev(serverRev);
        if (backendWins) await clearAllDirty();

        if (keepLocal.size > 0) {
          const keys = [...keepLocal];
          await pushSections(pickSections(localSettings, keys), serverRev, pickSections(dirty, keys) as DirtyMap);
        }
      } catch (err) {
        log.warn('Backend sync failed - staying on local:', err);
      }
    },
    [setSettings, settingsRef, stamp, persist],
  );

  // Re-sync when auth lands. On a sign-in the account's copy replaces local state.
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
