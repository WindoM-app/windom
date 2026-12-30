/**
 * Read this device's settings from chrome storage on startup: run the legacy
 * v1 -> v2 migration when needed, otherwise deep-merge what is stored with the
 * defaults. Focus is device-local and comes from chrome.storage.local.
 */
import { syncStorage, localStore } from './chrome-storage';
import { type Settings, defaultSettings, defaultLegacySettings } from '../types/settings';
import { migrateFlatToSectioned, isLegacySettings } from './migrateSettings';
import { createLogger } from './logger';
import {
  type SecretsStore,
  applySecrets,
  extractSecrets,
  loadSecrets,
  migrateSecretsFromSync,
  saveSecrets,
  setSecret,
  stripSecrets,
} from './secret-settings';
import { markDirty } from './settings-sync';
import { joinTemplates } from './template-storage';

const log = createLogger('settings');

function isPlainObject(value: unknown): value is object {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Deep-merge each stored section (2 levels) with defaults so new fields added after
 * the user's last save are not lost when a stored section object replaces the default
 * entirely.
 */
export function mergeWithDefaults(stored: Record<string, unknown>): Settings {
  const local = { ...(stored as unknown as Settings) };
  for (const key of Object.keys(defaultSettings) as (keyof Settings)[]) {
    const storedVal = stored[key as string];
    const defaultVal = defaultSettings[key];
    if (isPlainObject(storedVal) && isPlainObject(defaultVal)) {
      const defaultMap = defaultVal as unknown as Record<string, unknown>;
      const storedMap = storedVal as unknown as Record<string, unknown>;
      const sectionMerged: Record<string, unknown> = { ...defaultMap, ...storedMap };
      // Second pass: merge any nested objects within the section (e.g. integrations.spotify)
      for (const subKey of Object.keys(defaultMap)) {
        const subDefault = defaultMap[subKey];
        const subStored = storedMap[subKey];
        if (isPlainObject(subStored) && isPlainObject(subDefault)) {
          sectionMerged[subKey] = { ...subDefault, ...subStored };
        }
      }
      (local as unknown as Record<string, unknown>)[key as string] = sectionMerged;
    }
  }
  return local;
}

/** Device-local keys, falling back to a synced copy the migration could not move yet. */
async function effectiveSecrets(syncRaw: Record<string, unknown>): Promise<SecretsStore> {
  const out: SecretsStore = {};
  for (const src of [extractSecrets(syncRaw), await loadSecrets()]) {
    for (const [section, fields] of Object.entries(src)) {
      for (const [f, v] of Object.entries(fields)) {
        if (v !== '' || out[section]?.[f] === undefined) setSecret(out, section, f, v);
      }
    }
  }
  return out;
}

/**
 * On a new install, store the defaults for the sections that are not there. Never over one that is:
 * a migrated profile, or one Chrome has already synced down, has no `isFirstInstall` flag either.
 */
export async function seedFirstInstall(): Promise<void> {
  if (!(await syncStorage.get('isFirstInstall', true))) return;
  let present: Record<string, unknown>;
  try {
    present = (await chrome.storage.sync.get(null)) as Record<string, unknown>;
  } catch {
    return; // unreadable is not empty
  }
  const missing = Object.entries(stripSecrets(defaultSettings)).filter(([k]) => !(k in present));
  await syncStorage.setMultiple({ ...Object.fromEntries(missing), isFirstInstall: false });
}

export async function loadLocalSettings(): Promise<Settings> {
  let raw: Record<string, unknown>;
  try {
    raw = (await chrome.storage.sync.get(null)) as Record<string, unknown>;
  } catch (err) {
    // Fall back to defaults rather than leave the new tab blank.
    log.error('Could not read chrome.storage.sync - loading defaults:', err);
    raw = {};
  }

  if (isLegacySettings(raw)) {
    // Legacy v1 flat shape detected - migrate and rewrite storage as sectioned
    const local = migrateFlatToSectioned(raw);
    const { focus: migratedFocus, ...localWithoutFocus } = local;
    // Write the keys to local storage first; clear sync only once that worked.
    const legacySecrets = extractSecrets(local as unknown as Record<string, unknown>);
    const keysSafe = await saveSecrets(legacySecrets);
    const written = await syncStorage.setMultiple(
      (keysSafe ? stripSecrets(localWithoutFocus) : localWithoutFocus) as unknown as Record<string, unknown>,
    );
    // Only the old flat keys go, and only once the new shape is stored: sync also holds the user's todos.
    if (written) await chrome.storage.sync.remove(Object.keys(defaultLegacySettings));
    await localStore.set('windom_focus', migratedFocus);
    return local;
  }

  const stored = await syncStorage.getMultiple(defaultSettings as unknown as Record<string, unknown>);
  // Move any key still sitting in sync to this device (one-time, idempotent).
  const movedFromSync = await migrateSecretsFromSync(raw);
  if (movedFromSync) await markDirty(['background']); // so the backend copy is overwritten without the key
  const saved = joinTemplates(raw);
  const whole = saved.length ? { ...stored, templates: { saved } } : stored;
  const local = applySecrets(
    mergeWithDefaults(stripSecrets(whole as Record<string, unknown>)),
    await effectiveSecrets(raw),
  );
  // Focus is device-local - load from chrome.storage.local, not sync
  const focusData = await localStore.get<Settings['focus']>('windom_focus', defaultSettings.focus);
  return { ...local, focus: focusData };
}
