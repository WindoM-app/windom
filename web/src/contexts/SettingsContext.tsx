import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  useMemo,
} from 'react';
import { removeEmbedItem } from '../lib/spotify-embed';
import { removeDeviceSpotify } from '../lib/spotify-player';
import { localStore } from '../lib/chrome-storage';
import { writeSections } from '../lib/template-storage';
import { type Settings, defaultSettings } from '../types/settings';
import { SECRETS_KEY, stripSecrets, extractSecrets, saveSecrets } from '../lib/secret-settings';
import { loadLocalSettings, seedFirstInstall } from '../lib/settings-load';
import {
  subscribeToStore,
  notifyStore,
  getStoreSnapshot,
  pickSyncable,
  pickSections,
  type SetSettings,
} from '../lib/settings-store';
import { createCoalescedWriter } from '../lib/coalesced-write';
import { useSettingsBackendSync } from '../hooks/useSettingsBackendSync';
import { useSettingsCrossTab, KEY_TIMESTAMPS_STORAGE_KEY } from '../hooks/useSettingsCrossTab';

// SettingsProvider is the state container: it owns the settings state and the
// write paths (`update`, `updateMultiple`, `reset`). What happens around a write
// lives in focused pieces:
//   lib/settings-load.ts            reading storage on startup, legacy migration
//   lib/settings-store.ts           the snapshot behind useSettingsSection
//   hooks/useSettingsCrossTab.ts    other tabs' writes via chrome.storage.onChanged
//   hooks/useSettingsBackendSync.ts debounced push, reconcile on load, re-sync on login

interface SettingsContextValue {
  settings: Settings;
  loaded: boolean;
  get: <S extends keyof Settings>(section: S) => Settings[S];
  /**
   * Resolves `true` once the write reached chrome.storage, `false` when it did
   * not (quota exceeded, storage unavailable). The in-memory state is updated
   * either way, so a `false` means "shown but not persisted".
   */
  update: <S extends keyof Settings>(section: S, patch: Partial<Settings[S]>) => Promise<boolean>;
  /** Same contract as `update`: `false` when the storage write failed. */
  updateMultiple: (patches: Partial<Settings>) => Promise<boolean>;
  reset: () => Promise<void>;
  /** A change is on screen but storage refused it; cleared once it gets through. */
  saveFailed?: boolean;
}

export const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsRaw] = useState<Settings>({ ...defaultSettings });
  const [loaded, setLoaded] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const settingsRef = useRef<Settings>(settings);

  // `settingsRef` is the settings as of now, not as of the last render: two writes in one tick must
  // build on each other, or the second stores the section without the first.
  const setSettings = useCallback<SetSettings>((next) => {
    const resolved = typeof next === 'function' ? next(settingsRef.current) : next;
    settingsRef.current = resolved;
    setSettingsRaw(resolved);
    notifyStore(resolved);
  }, []);

  const { loadStamps, stamp } = useSettingsCrossTab(setSettings);
  // Settles once storage has been read (and migrated) on mount.
  const [initialLoad] = useState(() => {
    let done!: () => void;
    const promise = new Promise<void>((resolve) => (done = resolve));
    const state = { promise, ready: false, done: () => ((state.ready = true), done()) };
    return state;
  });

  const [syncWriter] = useState(() =>
    createCoalescedWriter(writeSections, undefined, {
      refresh: (keys) => {
        const now = getStoreSnapshot() as unknown as Record<string, unknown>;
        const sections = keys.filter((k) => k in now);
        return {
          ...stripSecrets(Object.fromEntries(sections.map((k) => [k, now[k]]))),
          [KEY_TIMESTAMPS_STORAGE_KEY]: stamp(sections),
        };
      },
      onStatus: setSaveFailed,
    }),
  );
  useEffect(() => {
    window.addEventListener('pagehide', syncWriter.close);
    window.addEventListener('pageshow', syncWriter.reopen);
    return () => {
      window.removeEventListener('pagehide', syncWriter.close);
      window.removeEventListener('pageshow', syncWriter.reopen);
    };
  }, [syncWriter]);

  const { syncWithBackend, queuePush, markUnsynced } = useSettingsBackendSync(
    setSettings,
    settingsRef,
    stamp,
    initialLoad.promise,
    syncWriter.write,
  );

  // Focus is device-local, so other tabs' changes arrive on the local area.
  useEffect(
    () =>
      localStore.onChange((changes) => {
        const focus = changes.windom_focus?.newValue as Settings['focus'] | undefined;
        if (focus) setSettings((prev) => ({ ...prev, focus }));
      }),
    [setSettings],
  );

  // Load settings on mount, running legacy migration if needed
  useEffect(() => {
    (async () => {
      try {
        const local = await loadLocalSettings();

        setSettings(local);
        await loadStamps();
        await seedFirstInstall();
      } finally {
        setLoaded(true);
        initialLoad.done();
      }
      await syncWithBackend();
    })();
  }, [syncWithBackend, setSettings, loadStamps, initialLoad]);

  const get = useCallback(<S extends keyof Settings>(section: S): Settings[S] => settings[section], [settings]);

  /** Apply `patches` to their sections, then store and queue for upload each whole section. */
  const write = useCallback(
    async (patches: Partial<Settings>): Promise<boolean> => {
      // Before storage is read the state is the defaults: writing a section now would store them over the user's.
      if (!initialLoad.ready) await initialLoad.promise;
      const keys = Object.entries(patches)
        .filter(([, v]) => v && typeof v === 'object')
        .map(([k]) => k);
      const stamps = stamp(keys);

      setSettings((prev) => {
        const next = { ...prev } as unknown as Record<string, object>;
        for (const k of keys) next[k] = { ...next[k], ...(patches as Record<string, object>)[k] };
        return next as unknown as Settings;
      });
      const sections = pickSections(settingsRef.current, keys);

      queuePush(sections);

      const [saved, savedSecrets] = await Promise.all([
        syncWriter.write({
          ...(stripSecrets(sections) as Record<string, unknown>),
          [KEY_TIMESTAMPS_STORAGE_KEY]: stamps,
        }),
        saveSecrets(extractSecrets(sections as Record<string, unknown>)),
        markUnsynced(keys),
      ]);
      return saved && savedSecrets;
    },
    [queuePush, markUnsynced, stamp, setSettings, syncWriter, initialLoad],
  );

  const update = useCallback(
    async <S extends keyof Settings>(section: S, patch: Partial<Settings[S]>): Promise<boolean> => {
      // Focus is device-local - store in chrome.storage.local only, never sync or backend
      if (section === 'focus') {
        setSettings((prev) => ({ ...prev, focus: { ...prev.focus, ...(patch as Partial<Settings['focus']>) } }));
        return localStore.set('windom_focus', settingsRef.current.focus);
      }
      return write({ [section]: patch } as Partial<Settings>);
    },
    [write, setSettings],
  );

  const updateMultiple = write;

  const reset = useCallback(async () => {
    setSettings({ ...defaultSettings });
    // Overwrite settings only: sync storage also holds the user's todos and events.
    // Through the writer, so an edit still waiting there cannot land afterwards.
    const written = syncWriter.write({
      ...(stripSecrets(defaultSettings) as unknown as Record<string, unknown>),
      [KEY_TIMESTAMPS_STORAGE_KEY]: stamp(Object.keys(defaultSettings)),
    });
    syncWriter.flush();
    await written;
    await localStore.remove(SECRETS_KEY);
    await localStore.set('windom_focus', defaultSettings.focus);
    await removeEmbedItem();
    await removeDeviceSpotify();
    // A reset is an edit like any other: the next sync uploads the defaults.
    await markUnsynced(Object.keys(pickSyncable(defaultSettings)));
  }, [stamp, setSettings, markUnsynced, syncWriter]);

  // Memoised: a new object every render re-rendered every consumer on every provider render.
  const value = useMemo(
    () => ({ settings, loaded, get, update, updateMultiple, reset, saveFailed }),
    [settings, loaded, get, update, updateMultiple, reset, saveFailed],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}

/**
 * Subscribe to a single settings section. Only re-renders when that section's
 * object reference changes - unrelated section updates are invisible to this hook.
 * Use instead of `useSettings().settings[section]` in performance-sensitive components.
 */
export function useSettingsSection<S extends keyof Settings>(section: S): Settings[S] {
  return useSyncExternalStore(subscribeToStore, () => getStoreSnapshot()[section]);
}
