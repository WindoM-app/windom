/**
 * Choices waiting for the user, kept on this device so they survive a reload. While one is pending
 * nothing of the look is uploaded or overwritten.
 *
 *   account  `other` is the account's look; this device's is the live settings
 *   tab      `other` is an editor's unsaved look; the live settings are what the other tab stored
 */
import { localStore } from './chrome-storage';
import type { Look } from './look';
import type { SyncBase } from './reconcile';

export type ConflictKind = 'account' | 'tab';

export interface Conflict {
  kind: ConflictKind;
  other: Look;
  /** When each was last changed, if known (epoch ms). */
  otherAt?: number;
  liveAt?: number;
}

export const CONFLICT_KEYS: Record<ConflictKind, string> = {
  account: 'windom_conflict_account',
  tab: 'windom_conflict_tab',
};
const BASE_KEY = 'windom_sync_base';
/** In this page: a conflict was raised or settled. `detail.raised` asks for the window. */
export const CONFLICT_EVENT = 'windom-conflict';

const tell = (raised: boolean) => window.dispatchEvent(new CustomEvent(CONFLICT_EVENT, { detail: { raised } }));

export async function getConflict(kind: ConflictKind): Promise<Conflict | null> {
  const value = await localStore.get<Conflict | null>(CONFLICT_KEYS[kind], null);
  return value && typeof value.other === 'object' ? value : null;
}

/** The one to ask about first. */
export const nextConflict = async (): Promise<Conflict | null> =>
  (await getConflict('account')) ?? (await getConflict('tab'));

export async function raiseConflict(conflict: Conflict): Promise<void> {
  const known = await getConflict(conflict.kind);
  await localStore.set(CONFLICT_KEYS[conflict.kind], conflict);
  // A newer account copy of a question already put does not reopen a window the user closed.
  tell(!known || conflict.kind === 'tab');
}

export async function clearConflict(kind: ConflictKind): Promise<void> {
  if (!(await getConflict(kind))) return;
  await localStore.remove(CONFLICT_KEYS[kind]);
  tell(false);
}

export async function getSyncBase(): Promise<SyncBase> {
  const value = await localStore.get<SyncBase | null>(BASE_KEY, null);
  return value && typeof value === 'object' ? value : {};
}

export async function setSyncBase(base: SyncBase): Promise<void> {
  await localStore.set(BASE_KEY, base);
}

export const clearSyncBase = () => localStore.remove(BASE_KEY);
