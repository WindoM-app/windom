/**
 * Creator handles: the public name in /u/<handle> and /creators/<handle>.
 *
 * A handle is lowercase ASCII `[a-z0-9-]`, 3-24 characters, starting and ending with a letter or digit, no double hyphen.
 * The input is NFKC-normalised first, so a full-width `ａｄｍｉｎ` becomes `admin` (and is then refused as reserved),
 * and anything still outside ASCII after that (a Cyrillic `а`, a Greek `ο`) is simply invalid: lookalikes cannot be claimed.
 */

/** Words nobody may claim: routes, roles and the brand. Compared after hyphens are removed too. */
const RESERVED = new Set(
  (
    'admin administrator api windom support help root system mod moderator staff team official security abuse ' +
    'postmaster webmaster www app apps about account settings login logout signin signup register auth oauth me you u ' +
    'user users creator creators community template templates collection collections tag tags trending new top ' +
    'explore search blog docs status privacy terms legal contact press jobs store billing pricing download null ' +
    'undefined anonymous everyone google chrome spotify github anthropic claude mail email noreply whatsnew ' +
    'extension feed rss static assets cdn health healthz'
  ).split(' '),
);

/** Names worth guarding against digit-for-letter spoofing (`adm1n`, `w1ndom`). */
const IMPERSONATION_TARGETS = ['admin', 'windom', 'support', 'moderator', 'staff', 'official', 'security'];

const SHAPE = /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/;

/** The canonical form of what a user typed or a URL carries: NFKC, trimmed, lowercase. Not yet validated. */
export function canonicalHandle(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase();
}

/** True for a string that has the shape of a handle (used to short-circuit lookups, not to claim). */
export function isHandleShaped(h: string): boolean {
  return SHAPE.test(h) && !h.includes('--');
}

/** Digits that stand in for letters, folded to letters; `1` is ambiguous, so it yields both readings. */
function skeletons(h: string): string[] {
  const base = h
    .replaceAll('-', '')
    .replaceAll('0', 'o')
    .replaceAll('3', 'e')
    .replaceAll('4', 'a')
    .replaceAll('5', 's')
    .replaceAll('7', 't');
  return [base.replaceAll('1', 'i'), base.replaceAll('1', 'l')];
}

export function isReservedHandle(h: string): boolean {
  if (RESERVED.has(h) || RESERVED.has(h.replaceAll('-', ''))) return true;
  return skeletons(h).some((s) => IMPERSONATION_TARGETS.includes(s));
}

export type HandleCheck = { ok: true; handle: string } | { ok: false; reason: 'invalid' | 'reserved' };

export function checkHandle(raw: string): HandleCheck {
  const handle = canonicalHandle(raw);
  if (!isHandleShaped(handle)) return { ok: false, reason: 'invalid' };
  if (isReservedHandle(handle)) return { ok: false, reason: 'reserved' };
  return { ok: true, handle };
}
