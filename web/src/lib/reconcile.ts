/**
 * What happens when the account's copy is read: other settings follow the revision rules
 * (settings-sync.ts), saved templates are merged, and the look is compared three ways - this device,
 * the account, and what both last agreed on. Only when both sides changed it is the user asked.
 */
import { defaultSettings, type Settings } from '../types/settings';
import type { SavedTemplate } from './dashboard-grid';
import { LOOK_SECTIONS, isDefaultLook, lookOf, pickLook, sameLook, stripLook, withLook, type Look } from './look';
import { mergeTemplates, sameTemplates } from './template-merge';
import { pickSections, SYNC_EXCLUDE } from './settings-store';

/** What this device and the account last agreed on. */
export interface SyncBase {
  look?: Look;
  templates?: SavedTemplate[];
}

export interface ReconcileInput {
  local: Settings;
  /** The account's copy; may lack sections or fields. */
  remote: Partial<Settings>;
  signIn: boolean;
  base: SyncBase;
  /** A choice about the look is already waiting. */
  pending: boolean;
  /** Sections edited here and not yet uploaded. */
  keepLocal: string[];
}

export interface Reconciled {
  merged: Settings;
  /** What to upload now. */
  push: Partial<Settings>;
  /** The account's look to ask about; null when there is nothing to ask. */
  conflict: Look | null;
  base: SyncBase;
}

/**
 * One section of the server copy over the local one. `integrations` holds one object
 * per provider, merged one level deeper: a server copy that lacks some of a provider's
 * keys (saved by an older server or extension) must not erase them here.
 */
function mergeSection(section: string, local: object, remote: object): object {
  const merged: Record<string, unknown> = { ...local, ...remote };
  if (section === 'integrations') {
    for (const [provider, fields] of Object.entries(remote)) {
      merged[provider] = { ...(local as Record<string, object>)[provider], ...(fields as object) };
    }
  }
  return merged;
}

/** `blend`: nothing meaningful was changed here, so the account's look, with this device's unsent sections. */
type Verdict = 'mine' | 'theirs' | 'blend' | 'ask';

function judge(input: ReconcileInput, mine: Look, theirs: Look, blend: Look): Verdict {
  const { remote, signIn, base, pending } = input;
  const offered = pickLook(remote);
  if (!Object.keys(offered).length || sameLook(mine, theirs)) return 'mine';
  if (pending) return 'ask';
  if (!signIn) {
    const mineChanged = base.look ? !sameLook(mine, base.look) : !sameLook(blend, theirs);
    if (!mineChanged) return base.look ? 'theirs' : 'blend';
    if (base.look && sameLook(theirs, base.look)) return 'mine';
  }
  if (isDefaultLook(mine)) return 'theirs';
  return isDefaultLook(lookOf(withLook(defaultSettings, offered))) ? 'mine' : 'ask';
}

export function reconcile(input: ReconcileInput): Reconciled {
  const { local, remote, signIn, base, keepLocal } = input;
  const kept = new Set(keepLocal);
  const sections = { ...local } as unknown as Record<string, object>;
  for (const [section, value] of Object.entries(remote)) {
    if (!value || typeof value !== 'object' || !(section in sections)) continue;
    if (SYNC_EXCLUDE.has(section as keyof Settings) || kept.has(section)) continue;
    sections[section] = mergeSection(section, sections[section]!, value);
  }

  const mine = lookOf(local);
  const offered = pickLook(remote);
  const theirs = lookOf(withLook(local, offered));
  const blend = lookOf(withLook(withLook(local, theirs), pickSections(mine, keepLocal)));
  const verdict = judge(input, mine, theirs, blend);
  const chosen = verdict === 'theirs' ? theirs : verdict === 'blend' ? blend : mine;
  const merged = withLook(sections as unknown as Settings, chosen);

  const theirSaved = remote.templates?.saved;
  const saved = theirSaved
    ? mergeTemplates(local.templates.saved, theirSaved, signIn ? undefined : base.templates)
    : local.templates.saved;
  merged.templates = { ...local.templates, saved };

  const send = new Set(keepLocal);
  // This device's look won over a different one, or the account signed into has none: it goes up.
  if (verdict === 'mine' && (Object.keys(offered).length ? !sameLook(mine, theirs) : signIn)) {
    for (const s of LOOK_SECTIONS) send.add(s);
  }
  if (theirSaved ? !sameTemplates(saved, theirSaved) : saved.length > 0) send.add('templates');
  else send.delete('templates');
  const push = pickSections(merged, [...send]);

  return {
    merged,
    push: verdict === 'ask' ? stripLook(push) : push,
    conflict: verdict === 'ask' ? theirs : null,
    base: { look: theirs, templates: theirSaved ?? [] },
  };
}
